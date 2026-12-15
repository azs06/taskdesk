// Shared connectors. A local (stdio) connector is one process for all sessions instead of one per session (with
// 9 sessions that was ~3.5 GB of npm/node processes). It runs in this service and reaches each session through the
// SDK's control protocol; sessions on another place get every connector this way (same logins, no key leaves this Mac).
// One upstream connection per connector serves every session (started when first needed, closed when idle);
// the answers to initialize and the */list calls are cached, so a new session does not start every server.
// Multiplayer: a person's own connectors never go through here (their session reaches their taskdesk gateway
// itself, mcp.ts personSessionMcp); this proxy only shares Taskdesk's own servers (the server browser), and never
// with the service's connector logins.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { ResultSchema, type JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js';
import type { McpServerConfig, McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import { cleanEnv } from './env.ts';
import { isServer } from './mode.ts';
import { isMultiplayer } from './people.ts';
import { readLive, updateLive } from './accounts.ts';
import { ReadBuffer, serializeMessage } from '@modelcontextprotocol/sdk/shared/stdio.js';
import { spawnOnMac, type MacProc } from './macchannel.ts';
import { realPointerUse, realPointerRefusal, withPanelNote, PANEL_NOTE } from './macpointer.ts';
import { userName } from './settings.ts';

const DATA_DIR = process.env.TASKDESK_DATA ?? path.join(os.homedir(), '.taskdesk');
const CACHE_FILE = path.join(DATA_DIR, 'mcp-cache.json');
const CACHE_TTL = 24 * 3600_000;
const IDLE_MS = 15 * 60_000;
const CALL_TIMEOUT = 30 * 60_000;

type Cfg = McpServerConfig & { person?: string | null; command?: string; args?: string[]; env?: Record<string, string>; url?: string; headers?: Record<string, string>; headersHelper?: string; type?: string; /** type 'mac': the computer's platform when it is not a Mac (cua_pc). */ computer?: string };
type Cached = { at: number; init?: { capabilities: unknown; serverInfo: unknown; instructions?: string }; lists: Record<string, unknown> };

let cache: Record<string, Cached> | null = null;
function loadCache(): Record<string, Cached> {
  if (!cache) {
    try {
      const raw: unknown = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
      cache = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, Cached>) : {};
      for (const [key, entry] of Object.entries(cache)) {
        if (!Number.isFinite(entry?.at) || !entry.lists || typeof entry.lists !== 'object' || Array.isArray(entry.lists)) delete cache[key];
      }
    } catch {
      cache = {};
    }
  }
  return cache;
}
const fresh = (c: Cached | undefined) => !!c && Date.now() - c.at < CACHE_TTL;

/** Reconnecting refreshes the handshake, not the age of the lists. Discard expired lists together. */
function currentEntry(key: string): Cached {
  const entries = loadCache();
  if (!fresh(entries[key])) entries[key] = { at: Date.now(), lists: {} };
  return entries[key];
}

let saveTimer: NodeJS.Timeout | null = null;
/** Entries unused this long go when the file is written: a stale entry is fetched again at its next use anyway, and
 *  without this the file only grew (one server: 48 MB, 185 of 191 entries past CACHE_TTL), rewritten whole each time. */
const CACHE_KEEP = 2 * CACHE_TTL;
export function pruneCache(c: Record<string, Cached>, now = Date.now()): number {
  let gone = 0;
  for (const [k, v] of Object.entries(c)) {
    if (!(now - (v?.at ?? 0) < CACHE_KEEP)) {
      delete c[k];
      gone++;
    }
  }
  return gone;
}
function saveCache() {
  saveTimer ??= setTimeout(() => {
    saveTimer = null;
    if (cache) pruneCache(cache);
    // A full disk (ENOSPC) or a read-only folder: the cache is only a speed-up, so it must not end the process.
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(CACHE_FILE, JSON.stringify(cache ?? {}));
    } catch (e) {
      console.error(`mcp-cache: ${(e as Error).message}`);
    }
  }, 5_000);
}

/** ${VAR} and ${VAR:-default} from this Mac's environment, as Claude Code expands them in MCP configs. */
const expand = (s: string) => s.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (_, k: string, d?: string) => process.env[k] ?? d ?? '');

/** Headers from a headersHelper command (prints a JSON object). */
function helperHeaders(name: string, cfg: Cfg): Promise<Record<string, string>> {
  if (!cfg.headersHelper) return Promise.resolve({});
  return new Promise((resolve, reject) => {
    execFile('/bin/sh', ['-c', cfg.headersHelper!], { env: cleanEnv({ CLAUDE_CODE_MCP_SERVER_NAME: name, CLAUDE_CODE_MCP_SERVER_URL: cfg.url ?? '' }), timeout: 30_000 }, (e, out) => {
      if (e) return reject(new Error(`${name}: its headers helper failed (${e.message.split('\n')[0]})`));
      try {
        resolve(JSON.parse(String(out)) as Record<string, string>);
      } catch {
        reject(new Error(`${name}: its headers helper did not print JSON`));
      }
    });
  });
}

type OAuthEntry = { serverName?: string; serverUrl?: string; accessToken?: string; refreshToken?: string; expiresAt?: number; clientId?: string; clientSecret?: string; redirectUri?: string };

/** The login Claude Code keeps for this connector in the Keychain ("name|hash" in mcpOAuth). */
function oauthKey(item: Record<string, unknown> | null, name: string, url: string): string | null {
  const all = (item?.mcpOAuth ?? {}) as Record<string, OAuthEntry>;
  const norm = (u?: string) => (u ?? '').replace(/\/+$/, '');
  return Object.keys(all).find((k) => k.split('|')[0] === name && norm(all[k].serverUrl) === norm(url)) ?? null;
}

/** OAuth for an HTTP connector with this Mac's login. A refresh is written back, so Claude Code here keeps working. */
function keychainAuth(name: string, url: string): OAuthClientProvider {
  let kept: OAuthEntry | null = null; // a refresh the Keychain did not take
  const entry = (): OAuthEntry | null => {
    if (kept) return kept;
    const item = readLive();
    const k = oauthKey(item, name, url);
    return k ? ((item!.mcpOAuth as Record<string, OAuthEntry>)[k] ?? null) : null;
  };
  const redirect = () => entry()?.redirectUri ?? 'http://localhost/callback';
  return {
    get redirectUrl() {
      return redirect();
    },
    get clientMetadata() {
      return { redirect_uris: [redirect()], client_name: 'Claude Code' };
    },
    clientInformation() {
      const e = entry();
      return e?.clientId ? { client_id: e.clientId, ...(e.clientSecret ? { client_secret: e.clientSecret } : {}) } : undefined;
    },
    tokens() {
      const e = entry();
      if (!e?.accessToken) return undefined;
      return {
        access_token: e.accessToken,
        token_type: 'Bearer',
        ...(e.refreshToken ? { refresh_token: e.refreshToken } : {}),
        ...(e.expiresAt ? { expires_in: Math.max(0, Math.round((e.expiresAt - Date.now()) / 1000)) } : {}),
      };
    },
    saveTokens(t) {
      const fresh = { accessToken: t.access_token, ...(t.refresh_token ? { refreshToken: t.refresh_token } : {}), ...(t.expires_in ? { expiresAt: Date.now() + t.expires_in * 1000 } : {}) };
      try {
        updateLive((item) => {
          const k = oauthKey(item, name, url);
          if (!k) return;
          const all = item.mcpOAuth as Record<string, OAuthEntry>;
          all[k] = { ...all[k], ...fresh };
        });
        kept = null;
      } catch (e) {
        kept = { ...(entry() ?? {}), ...fresh };
        console.error(`taskdesk: ${name}: the refreshed login could not be saved to the Keychain (${(e as Error).message}); it is kept in memory`);
      }
    },
    redirectToAuthorization() {
      throw new Error(isServer() ? `${name} needs a new login on the server: in Taskdesk ⇧M → Sign in to a connector, pick ${name}.` : `${name} needs a new login on the Mac: open Claude Code there, run /mcp and pick ${name}.`);
    },
    saveCodeVerifier() {},
    codeVerifier() {
      throw new Error(`${name} needs a new login on ${isServer() ? 'the server' : 'the Mac'}.`);
    },
  };
}

/**
 * A stdio MCP server that runs on the person's computer (Cua Driver: cua_mac on a Mac, cua_pc on a Windows PC or a Linux
 * desktop), its stdin and stdout over the computer channel. A Mac or a Linux desktop starts it through the login shell,
 * so its PATH finds it; the Windows desktop app by the installed driver's full path (electron/computeragent.cjs).
 */
export class MacStdioTransport implements Transport {
  onclose?: () => void;
  onerror?: (e: Error) => void;
  onmessage?: (m: JSONRPCMessage) => void;
  private proc: MacProc | null = null;
  private readonly buf = new ReadBuffer();
  private readonly o: { person: string | null; argv: string[]; label: string };
  constructor(o: { person: string | null; argv: string[]; label: string }) {
    this.o = o;
  }
  async start() {
    const p = spawnOnMac(this.o.person, { argv: this.o.argv, cwd: '~', taskId: 'mcp', label: this.o.label, kind: 'tool' });
    this.proc = p;
    p.stdout.on('data', (d: Buffer) => this.onData(d));
    p.stderr.on('data', () => {});
    p.on('error', (e: Error) => this.onerror?.(e));
    p.once('exit', () => {
      this.proc = null;
      this.onclose?.();
    });
  }
  /** One chunk of the computer process's output: every complete message to `onmessage`. Over the read buffer's limit
   *  (10 MiB unread, such as one huge tool result) `append` throws; the error goes to `onerror` and this process ends,
   *  as the SDK's own stdio transport does, so one connector fails and the service keeps running (#1864). */
  onData(d: Buffer) {
    try {
      this.buf.append(d);
    } catch (e) {
      this.onerror?.(e as Error);
      this.close().catch(() => {});
      return;
    }
    for (;;) {
      let m: JSONRPCMessage | null;
      try {
        m = this.buf.readMessage();
      } catch (e) {
        this.onerror?.(e as Error);
        continue;
      }
      if (!m) break;
      this.onmessage?.(m);
    }
  }
  async send(m: JSONRPCMessage) {
    const p = this.proc;
    if (!p) throw new Error('The computer is not connected.');
    await new Promise<void>((resolve) => p.stdin.write(serializeMessage(m), () => resolve()));
  }
  async close() {
    this.proc?.kill('SIGTERM');
  }
}

async function openTransport(name: string, cfg: Cfg, cwd: string): Promise<Transport> {
  const type: string = cfg.type ?? 'stdio';
  if (type === 'mac') {
    if (!cfg.command) throw new Error(`${name}: no command`);
    return new MacStdioTransport({ person: cfg.person ?? null, argv: [cfg.command, ...(cfg.args ?? [])], label: `${name} (MCP server)` });
  }
  if (type === 'stdio') {
    if (!cfg.command) throw new Error(`${name}: no command`);
    const env: Record<string, string> = cleanEnv();
    for (const [k, v] of Object.entries(cfg.env ?? {})) env[k] = expand(v);
    return new StdioClientTransport({ command: expand(cfg.command), args: (cfg.args ?? []).map(expand), env, cwd, stderr: 'ignore' });
  }
  if (type === 'http' || type === 'sse') {
    const url = new URL(expand(cfg.url ?? ''));
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(cfg.headers ?? {})) headers[k] = expand(v);
    Object.assign(headers, await helperHeaders(name, cfg));
    const hasAuth = Object.keys(headers).some((h) => h.toLowerCase() === 'authorization');
    // Multiplayer: the service's logins belong to nobody; never lend them to a session.
    const authProvider = hasAuth || isMultiplayer() ? undefined : keychainAuth(name, url.toString());
    return type === 'sse' ? new SSEClientTransport(url, { requestInit: { headers }, authProvider }) : new StreamableHTTPClientTransport(url, { requestInit: { headers }, authProvider });
  }
  throw new Error(`${name}: connector type "${type}" is not supported on another place`);
}

type Up = { client: Promise<Client>; last: number; timer: NodeJS.Timeout | null; /** Calls running on this connection now. */ busy: number };
const ups = new Map<string, Up>();
/** The processes of the shared local connectors, stopped when the service exits. */
const pids = new Set<number>();
process.on('exit', () => {
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // already gone
    }
  }
});

function closeUp(key: string) {
  const u = ups.get(key);
  if (!u) return;
  if (u.timer) clearTimeout(u.timer);
  ups.delete(key);
  void u.client.then((c) => c.close()).catch(() => {});
}

/** The shared connection to a connector, started when first needed. */
function upstream(key: string, cacheKey: string, name: string, cfg: Cfg, cwd: string): Promise<Client> {
  let u = ups.get(key);
  if (!u) {
    const client = (async () => {
      const c = new Client({ name: 'taskdesk', version: '1' }, { capabilities: {} });
      const t = await openTransport(name, cfg, cwd);
      await c.connect(t);
      const pid = t instanceof StdioClientTransport ? t.pid : null;
      if (pid) pids.add(pid);
      // A crashed or closed server is started again by the next call, not kept as a dead connection.
      c.onclose = () => {
        if (pid) pids.delete(pid);
        if (ups.get(key)?.client === client) {
          const u = ups.get(key)!;
          if (u.timer) clearTimeout(u.timer);
          ups.delete(key);
        }
      };
      const entry = currentEntry(cacheKey);
      entry.init = { capabilities: c.getServerCapabilities() ?? {}, serverInfo: c.getServerVersion() ?? { name, version: '0' }, instructions: c.getInstructions() };
      saveCache();
      return c;
    })();
    client.catch(() => {
      if (ups.get(key)?.client === client) ups.delete(key);
    });
    u = { client, last: Date.now(), timer: null, busy: 0 };
    ups.set(key, u);
  }
  u.last = Date.now();
  if (u.timer) clearTimeout(u.timer);
  armIdle(key, u, IDLE_MS + 1000);
  return u.client;
}

/** Closes the connection once it has been idle for IDLE_MS; a connection with a call running is never idle. */
function armIdle(key: string, u: Up, ms: number) {
  u.timer = setTimeout(() => {
    if (ups.get(key) !== u) return;
    const idle = u.busy > 0 ? 0 : Date.now() - u.last;
    if (idle >= IDLE_MS) closeUp(key);
    else armIdle(key, u, IDLE_MS - idle + 1000);
  }, ms);
}

/** A connector that runs on the person's Mac (not on a Windows PC or a Linux desktop): macOS-only notes apply. */
const macOs = (cfg: Cfg) => (cfg.type as string | undefined) === 'mac' && (!cfg.computer || cfg.computer === 'mac');

type Req = { jsonrpc: '2.0'; id: string | number; method: string; params?: Record<string, unknown> };

async function answer(key: string, cacheKey: string, name: string, cfg: Cfg, cwd: string, m: Req, signal?: AbortSignal): Promise<{ result?: unknown; error?: { code: number; message: string; data?: unknown } }> {
  const throwIfAborted = () => {
    if (signal?.aborted) throw signal.reason ?? new Error('Cancelled');
  };
  const cached = loadCache()[cacheKey];
  if (m.method === 'ping') return { result: {} };
  if (m.method === 'initialize') {
    if (!fresh(cached) || !cached?.init) {
      const c = await upstream(key, cacheKey, name, cfg, cwd);
      // A connector already running (its upstream kept) does not run upstream's first-start code again: renew the
      // entry here, also when pruneCache took it while the connector ran.
      const entry = currentEntry(cacheKey);
      if (!entry.init) {
        entry.init = { capabilities: c.getServerCapabilities() ?? {}, serverInfo: c.getServerVersion() ?? { name, version: '0' }, instructions: c.getInstructions() };
        saveCache();
      }
    }
    let init = loadCache()[cacheKey]!.init!;
    // Cua Driver on the person's Mac: how to get through Open/Save panels in the background (macpointer.ts; macOS only).
    if (macOs(cfg)) init = { ...init, instructions: `${init.instructions ?? ''}\n\nTaskdesk: ${PANEL_NOTE}`.trim() };
    return { result: { protocolVersion: (m.params?.protocolVersion as string) ?? '2025-06-18', ...init, ...(init.instructions ? {} : { instructions: undefined }) } };
  }
  const isList = m.method.endsWith('/list') && !m.params?.cursor;
  if (isList && fresh(cached) && cached!.lists[m.method]) return { result: cached!.lists[m.method] };
  throwIfAborted();
  const client = await upstream(key, cacheKey, name, cfg, cwd);
  throwIfAborted();
  const running = ups.get(key);
  if (running) running.busy++;
  let result;
  try {
    result = await client.request({ method: m.method, params: m.params } as never, ResultSchema, { signal, timeout: CALL_TIMEOUT, resetTimeoutOnProgress: true });
  } finally {
    if (running) {
      running.busy--;
      running.last = Date.now();
    }
  }
  if (isList) {
    const entry = currentEntry(cacheKey);
    // The same list again (the common case) changes nothing on disk: no rewrite of the whole file.
    if (JSON.stringify(entry.lists[m.method]) !== JSON.stringify(result)) {
      entry.lists[m.method] = result;
      saveCache();
    }
  }
  return { result };
}

type ToolCall = { name?: string; arguments?: Record<string, unknown> };
type ToolResult = { content?: { type: string; text?: string }[]; structuredContent?: { pages?: { id?: unknown; selected?: unknown }[] }; isError?: boolean };

/** Tools of this connector that take a pageId (from the cached tools/list), or null when it has no pages. */
function pageTools(key: string): Set<string> | null {
  const tools = (loadCache()[key]?.lists['tools/list'] as { tools?: { name: string; inputSchema?: { properties?: Record<string, unknown> } }[] } | undefined)?.tools;
  if (!tools?.some((t) => t.name === 'select_page') || !tools.some((t) => t.name === 'new_page')) return null;
  return new Set(tools.filter((t) => t.inputSchema?.properties && 'pageId' in t.inputSchema.properties).map((t) => t.name));
}

/** The page a new_page result selected. */
function selectedPage(r: ToolResult): number | null {
  const s = r.structuredContent?.pages?.find((p) => p.selected === true && typeof p.id === 'number');
  if (s) return s.id as number;
  for (const c of r.content ?? []) {
    const m = c.type === 'text' && c.text ? /^(\d+): .*\[selected\]/m.exec(c.text) : null;
    if (m) return Number(m[1]);
  }
  return null;
}

/**
 * A connector as an SDK MCP server (raw JSON-RPC, every method), shared by every session that uses it.
 * cwd: where a stdio server starts; servers with the same config and cwd are one process.
 * A browser connector (chrome-devtools) has one "selected page" for all its clients, so each session keeps its own:
 * calls without a pageId go to the page this session last opened or selected.
 */
/** Per connector: the tool call that runs now (calls of a server browser run one at a time, see `tabs`). */
const callChains = new Map<string, Promise<unknown>>();

export type ProxyOpts = {
  /** The server browser's tabs per task: its calls run one at a time, each marked with this task while it runs. */
  tabs?: { task: string; mark: (task: string | null, tool?: string) => void };
  /** Shared cache key for initialize / tools/list when each task uses its own upstream process (e.g. browser_mac). */
  cacheKey?: string;
};

/**
 * The kit's own entry for a connector of this computer (`connectors.json`: its account, email, scopes …), or '' when
 * the kit does not manage it. A kit connector's address stays the same when its account changes (`taskdesk add google
 * --account x --email new@…`), so without this the cached initialize (whose instructions name the account) and lists
 * of the old account were served to new sessions for up to a day. Person-scoped names (`name@person`) are left out:
 * their kit is the person's own, not the one in this home.
 */
let kitFile: { path: string; mtimeMs: number; connectors: Record<string, unknown> } | null = null;
export function kitStamp(name: string, file = path.join(process.env.TASKDESK_KIT_HOME ?? path.join(os.homedir(), '.config', 'taskdesk'), 'connectors.json')): string {
  if (name.includes('@')) return '';
  const base = name.split('#')[0];
  let mtimeMs: number;
  try {
    mtimeMs = fs.statSync(file).mtimeMs;
  } catch {
    return '';
  }
  if (!kitFile || kitFile.path !== file || kitFile.mtimeMs !== mtimeMs) {
    let connectors: Record<string, unknown> = {};
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as { connectors?: unknown };
      if (raw?.connectors && typeof raw.connectors === 'object' && !Array.isArray(raw.connectors)) connectors = raw.connectors as Record<string, unknown>;
    } catch {
      // A half-written or broken file: treat it as no kit entry; the next change of the file reads it again.
    }
    kitFile = { path: file, mtimeMs, connectors };
  }
  const entry = kitFile.connectors[base];
  return entry === undefined ? '' : JSON.stringify(entry);
}

export function proxyServer(name: string, config: McpServerConfig, cwd = os.homedir(), opts: ProxyOpts = {}): McpSdkServerConfigWithInstance {
  const cfg = config as Cfg;
  const key = `${name}:${crypto.createHash('sha1').update(JSON.stringify(cfg) + (cfg.type && cfg.type !== 'stdio' ? '' : cwd) + kitStamp(name)).digest('hex').slice(0, 12)}`;
  const cacheKey = opts.cacheKey ?? key;
  let page: number | null = null; // this session's page
  const inflight = new Map<string | number, AbortController>();
  const cancelOne = (id: string | number, reason: string) => {
    const ac = inflight.get(id);
    if (!ac) return;
    inflight.delete(id);
    ac.abort(reason);
  };
  const cancelAll = (reason: string) => {
    for (const [id, ac] of [...inflight]) {
      inflight.delete(id);
      ac.abort(reason);
    }
  };
  const instance = {
    async connect(t: Transport) {
      const prevOnClose = t.onclose;
      t.onclose = () => {
        cancelAll('Session closed');
        prevOnClose?.();
      };
      t.onmessage = (msg: JSONRPCMessage) => {
        if ('method' in msg && !('id' in msg)) {
          if (msg.method === 'notifications/cancelled') {
            const params = (msg as { params?: { requestId?: string | number; reason?: string } }).params;
            if (params?.requestId !== undefined) cancelOne(params.requestId, params.reason ?? 'Cancelled');
          }
          return;
        }
        if (!('method' in msg) || !('id' in msg)) return; // stray responses
        let m = msg as unknown as Req;
        const call = m.method === 'tools/call' ? (m.params as ToolCall | undefined) : undefined;
        const paged = call?.name ? pageTools(cacheKey) : null;
        if (paged && call?.name && page !== null && paged.has(call.name) && call.name !== 'close_page' && call.arguments?.pageId === undefined) {
          m = { ...m, params: { ...m.params, arguments: { ...call.arguments, pageId: page } } };
        }
        // Cua Driver on the person's computer (Mac, Windows PC, Linux desktop) stays in the background: never their real
        // pointer or focus.
        const why = (cfg.type as string | undefined) === 'mac' && call?.name ? realPointerUse(call.name, call.arguments) : null;
        if (why) {
          void t.send({ jsonrpc: '2.0', id: m.id, result: realPointerRefusal(why, userName(cfg.person ?? null), macOs(cfg)) } as JSONRPCMessage).catch(() => {});
          return;
        }
        const ac = new AbortController();
        inflight.set(m.id, ac);
        const tabs = opts.tabs;
        const run = (): Promise<Awaited<ReturnType<typeof answer>>> => {
          if (!tabs || m.method !== 'tools/call') return answer(key, cacheKey, name, cfg, cwd, m, ac.signal);
          // One call at a time per browser, so every tab a call touches belongs to its task (chrome-devtools-mcp
          // runs its tools one at a time anyway).
          const prev = callChains.get(key) ?? Promise.resolve();
          const mine = prev
            .catch(() => {})
            .then(async () => {
              if (ac.signal.aborted) throw ac.signal.reason ?? new Error('Cancelled');
              tabs.mark(tabs.task, call?.name);
              try {
                return await answer(key, cacheKey, name, cfg, cwd, m, ac.signal);
              } finally {
                tabs.mark(null);
              }
            });
          const tail = mine.catch(() => {});
          callChains.set(key, tail);
          void tail.finally(() => {
            if (callChains.get(key) === tail) callChains.delete(key);
          });
          return mine;
        };
        run()
          .then((r) => {
            if (ac.signal.aborted) return null;
            if (paged && call?.name && r.result && !(r.result as ToolResult).isError) {
              const pid = (m.params as ToolCall).arguments?.pageId;
              if (call.name === 'new_page') page = selectedPage(r.result as ToolResult) ?? page;
              else if (call.name === 'select_page' && typeof pid === 'number') page = pid;
              else if (call.name === 'close_page' && pid === page) page = null;
            }
            if (macOs(cfg) && call?.name && r.result) return { ...r, result: withPanelNote(call.name, r.result) };
            return r;
          })
          .then((r) => {
            if (!r || ac.signal.aborted) return;
            return t.send({ jsonrpc: '2.0', id: m.id, ...(r.error ? { error: r.error } : { result: r.result }) } as JSONRPCMessage);
          })
          .catch((e: unknown) => {
            if (ac.signal.aborted) return;
            const err = e as { code?: unknown; message?: string; data?: unknown };
            const code = typeof err.code === 'number' ? err.code : -32603;
            void t.send({ jsonrpc: '2.0', id: m.id, error: { code, message: err.message ?? String(e), ...(err.data !== undefined ? { data: err.data } : {}) } } as JSONRPCMessage).catch(() => {});
          })
          .finally(() => {
            if (inflight.get(m.id) === ac) inflight.delete(m.id);
          });
      };
      await t.start();
    },
    async close() {
      cancelAll('Proxy closed');
    },
  };
  return { type: 'sdk', name, instance } as unknown as McpSdkServerConfigWithInstance;
}

/** Stop every upstream connection (service shutdown). */
export function closeProxies() {
  for (const key of [...ups.keys()]) closeUp(key);
}

const running = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/**
 * Service shutdown: SIGTERM every local connector process and wait until they are gone, SIGKILL after `ms`.
 * Some take a few seconds to shut down (chrome-devtools-mcp up to 5 s); a service that exits at once leaves them in its
 * cgroup, where systemd finds them as left-over processes at the next start (issue #249). Resolves with how many had
 * to be killed.
 */
export async function stopConnectors(ms = 6_000, set: Set<number> = pids): Promise<number> {
  const live = [...set].filter(running);
  for (const pid of live) {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // already gone
    }
  }
  for (const end = Date.now() + ms; live.some(running) && Date.now() < end; ) await new Promise((r) => setTimeout(r, 50));
  let killed = 0;
  for (const pid of live.filter(running)) {
    try {
      process.kill(pid, 'SIGKILL');
      killed++;
    } catch {
      // already gone
    }
  }
  set.clear();
  return killed;
}
