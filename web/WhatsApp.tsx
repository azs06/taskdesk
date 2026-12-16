// ⇧H · Settings › Messenger apps › WhatsApp: talk to your Taskdesk agent from WhatsApp (server/whatsapp.ts). A number of your own is
// linked to Taskdesk as a WhatsApp linked device (QR code, or a pairing code for the number); only numbers you allow
// reach your agent. Shows what it is, the link step, who may write, the state, and Unlink. docs/whatsapp.md.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type WhatsAppStatus } from "./api.ts";
import { SetGroup, SetRow, SetTitle } from "./Settings.tsx";
import { AssistantNote } from "./Messenger.tsx";
import { getMe } from "./team.ts";
import { Badge, Button, Notice, Segmented, Select, SkeletonRows, Shimmer } from "./ui.tsx";
import { Input } from "./components/ui/input.tsx";
import { Checkbox } from "./components/ui/checkbox.tsx";
import { serverText, uiLocale, t, useT, useTN } from "./i18n.ts";
import { useConfirm } from "./ConfirmDialog.tsx";
import { QrCode } from "./QrCode.tsx";

/** A phone number as WhatsApp keys it (the server's normalizeNumber): digits with the country code, else null. */
export function waNumber(raw: string): string | null {
  let d = raw.trim();
  if (/^(\+|00)/.test(d)) d = d.replace(/\(\s*0\s*\)/, "");
  d = d.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  d = d.replace(/\D/g, "");
  return /^[1-9]\d{6,14}$/.test(d) ? d : null;
}

/** The words for a state: linked and up, linked but down, or not linked. */
export function waStateText(s: { linked?: boolean; state: WhatsAppStatus["state"]; number?: string | null }): { text: string; tone: "ok" | "bad" | "" } {
  if (s.state === "connected") return { text: t("Linked"), tone: "ok" };
  if (s.state === "linking") return { text: t("Waiting for the scan"), tone: "" };
  if (s.linked || s.number) return { text: s.state === "connecting" ? t("Connecting…") : t("Disconnected"), tone: "bad" };
  return { text: t("Not linked"), tone: "" };
}

export function WhatsAppPage({ onChanged, flash, inboxOn }: { onChanged: () => void; flash: (m: string) => void; inboxOn?: boolean }) {
  const tr = useT();
  const [confirmUi, ask] = useConfirm();
  const tn = useTN();
  const [st, setSt] = useState<WhatsAppStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState("");
  const [byCode, setByCode] = useState(false);
  const [add, setAdd] = useState("");
  const [mine, setMine] = useState("");
  const [second, setSecond] = useState(false);
  const live = useRef(true);
  const reqSeq = useRef(0);
  const inFlight = useRef(false);

  const load = useCallback(
    (force = true) => {
      if (!force && inFlight.current) return;
      const seq = ++reqSeq.current;
      inFlight.current = true;
      return api
        .whatsappStatus()
        .then((s) => {
          if (!live.current || seq !== reqSeq.current) return;
          setSt((old) => {
            if (old && old.state !== "connected" && s.state === "connected") onChanged();
            return s;
          });
        })
        .catch((e) => live.current && seq === reqSeq.current && setError((e as Error).message))
        .finally(() => {
          if (seq === reqSeq.current) inFlight.current = false;
        });
    },
    [onChanged],
  );
  useEffect(() => {
    live.current = true;
    void load(true);
    return () => {
      live.current = false;
    };
  }, [load]);
  // While a link waits for the scan (or reconnects), look again every 2 s.
  const polling = st?.state === "linking" || st?.state === "connecting";
  useEffect(() => {
    if (!polling) return;
    const t = setInterval(() => void load(false), 2000);
    return () => clearInterval(t);
  }, [polling, load]);

  const run = (p: Promise<WhatsAppStatus>, done?: string) => {
    setBusy(true);
    setError("");
    const seq = ++reqSeq.current;
    return p
      .then((s) => {
        if (seq === reqSeq.current) setSt(s);
        onChanged();
        if (done) flash(done);
        return true;
      })
      .catch((e) => {
        setError((e as Error).message);
        return false;
      })
      .finally(() => setBusy(false));
  };
  const link = () => {
    // The person's own WhatsApp (the number they write from) can never be the linked one; the server refuses it too.
    const n = byCode ? waNumber(phone) : null;
    if (n && st?.allow.includes(n)) return void setError(tr("That is your own WhatsApp number. Link the second WhatsApp with its own number instead."));
    void run(api.whatsappLink(byCode ? phone : undefined));
  };
  const saveMine = () => {
    const n = waNumber(mine);
    if (!n) return void setError(tr("Write your number with its country code, e.g. +1 555 0100."));
    void saveAllow([n]).then((ok) => ok && setMine(""));
  };
  const unlink = async () => {
    if (!(await ask({ title: tr("Unlink WhatsApp?"), body: tr("Taskdesk logs out as a linked device of that number. Link it again any time."), action: tr("Unlink") }))) return;
    void run(api.whatsappUnlink(), tr("WhatsApp unlinked."));
  };
  const saveAllow = (list: string[]) => run(api.whatsappAllow(list), tr("Saved who may write to the assistant."));

  if (!st) {
    return (
      <>
        <SetTitle title="WhatsApp" />
        {error ? (
          <Notice tone="danger" inline as="p" className="mrow">{error}</Notice>
        ) : (
          <SetGroup>
            <SkeletonRows variant="settings" rows={3} label={tr("Loading…")} trailing="switch" />
          </SetGroup>
        )}
      </>
    );
  }
  const state = waStateText(st);
  const linked = st.state === "connected" || !!st.number;
  const linking = st.state === "linking";
  return (
    <>
      <SetTitle
        title="WhatsApp"
        sub={tr("Talk to your personal assistant from WhatsApp.")}
        info={
          <>
            {tr("Give Taskdesk a WhatsApp number of its own (a second SIM, an eSIM or a WhatsApp Business number) and link it here. Then you write to that number from your own WhatsApp: the assistant answers there, with the same access as your chats.")}
            <ul className="wa-points">
              <li>{tr("Only the numbers you allow below reach the assistant. Every other chat, group or status is ignored.")}</li>
              <li>{tr("Voice notes work (Taskdesk writes them down), and so do photos and files.")}</li>
              <li>
                {tn("Commands: {list}.", { list: tn("{new} starts a fresh chat, {stop} stops the agent, {help} lists them", { new: <b>/new</b>, stop: <b>/stop</b>, help: <b>/help</b> }) })}
              </li>
            </ul>
          </>
        }
      >
        <span data-testid="wa-state">
          <Badge tone={state.tone || "neutral"}>{state.text.endsWith("…") ? <Shimmer>{state.text}</Shimmer> : state.text}</Badge>
        </span>
      </SetTitle>
      <AssistantNote inboxOn={inboxOn} />

      {st.line ? (
        <SetGroup title={tr("Your chat")}>
          <SetRow label={tr("Runs on the number of")} tip={tr("Someone on this server shares their linked number with you; your messages go to your own agent")}>
            <span className="mono">{st.line}</span>
          </SetRow>
        </SetGroup>
      ) : linked ? (
        <SetGroup title={tr("Linked number")}>
          <SetRow label={<span className="mono">{st.number ? `+${st.number}` : "—"}</span>} tip={tr("The number Taskdesk is linked to as a WhatsApp linked device")}>
            <Badge tone={state.tone || "neutral"}>{state.text.endsWith("…") ? <Shimmer>{state.text}</Shimmer> : state.text}</Badge>
            <Button size="sm" onClick={() => void unlink()} disabled={busy} tip={tr("Log Taskdesk out of this number")}>
              {tr("Unlink")}
            </Button>
            {confirmUi}
          </SetRow>
        </SetGroup>
      ) : !st.allow.length ? (
        <SetGroup
          title={tr("Step 1: Your own WhatsApp number")}
          foot={tr("The number you use WhatsApp with every day. You write to the assistant from it, so it stays as it is and is never linked to Taskdesk.")}
        >
          <SetRow label={tr("Your WhatsApp number")} tip={tr("With the country code")}>
            <Input
              className="set-input"
              value={mine}
              onChange={(e) => setMine(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && saveMine()}
              placeholder="+1 555 0100"
              inputMode="tel"
              aria-label={tr("Your WhatsApp number")}
              spellCheck={false}
              data-testid="wa-own-input"
            />
            <Button variant="primary" size="sm" onClick={saveMine} disabled={busy || !mine.trim()} data-testid="wa-own-next">
              {tr("Continue")}
            </Button>
          </SetRow>
        </SetGroup>
      ) : (
        <>
          <SetGroup title={tr("Step 2: A second WhatsApp for Taskdesk")}>
            <div className="mrow wa-second" data-testid="wa-second">
              <p className="wa-warn">
                {tn("Do not link your own WhatsApp ({number}). A WhatsApp account cannot chat with itself: Taskdesk needs a WhatsApp account of its own, with a second number.", { number: <span className="mono">{st.allow.map((n) => `+${n}`).join(", ")}</span> })}
              </p>
              <ol className="wa-steps">
                <li>{tr("Get a second number: a second SIM, an eSIM or a prepaid number.")}</li>
                <li>{tr("Install WhatsApp Business as a second app on your phone. It runs next to your normal WhatsApp.")}</li>
                <li>{tr("Register WhatsApp Business with the second number. It stays empty: it is the assistant's account.")}</li>
                <li>{tr("Link that account below, never your own WhatsApp.")}</li>
              </ol>
              <label className="wa-confirm">
                <Checkbox checked={second || linking} disabled={linking} onCheckedChange={(v) => setSecond(v === true)} data-testid="wa-second-ok" />
                <span>{tn("I set up a second WhatsApp with another number, not {number}", { number: <span className="mono">{st.allow.map((n) => `+${n}`).join(", ")}</span> })}</span>
              </label>
            </div>
            {!second && !linking && st.error && <Notice tone="danger" inline as="p" className="mrow">{serverText(st.error)}</Notice>}
          </SetGroup>
          {(second || linking) && (
          <SetGroup
            title={tr("Step 3: Link the second WhatsApp")}
            note={tr("Taskdesk shows up on the phone as a linked device (like WhatsApp Web), named “Taskdesk”. You can remove it there any time: Settings › Linked devices.")}
          >
            {!linking && (
              <>
                <SetRow label={tr("How")}>
                  <Segmented
                    label={tr("How")}
                    value={byCode ? "code" : "qr"}
                    onChange={(v) => setByCode(v === "code")}
                    options={[
                      { value: "qr", label: tr("QR code") },
                      { value: "code", label: tr("Code by phone number") },
                    ]}
                  />
                </SetRow>
                {byCode && (
                  <SetRow label={tr("The second number")} tip={tr("With the country code")}>
                    <Input
                      className="set-input"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+1 555 0100"
                      inputMode="tel"
                      aria-label={tr("The second number")}
                      spellCheck={false}
                    />
                  </SetRow>
                )}
                <SetRow label="">
                  <Button busy={busy} variant="primary" size="sm" onClick={() => void link()} disabled={busy || (byCode && !phone.trim())} data-testid="wa-link">
                    {busy ? tr("Starting…") : byCode ? tr("Get the code") : tr("Show the QR code")}
                  </Button>
                </SetRow>
              </>
            )}
            {linking && (
              <>
                {st.code ? (
                  <div className="mrow wa-code-box">
                    <ol className="wa-steps">
                      <li>{tr("Open the second WhatsApp (WhatsApp Business), not your own: Settings › Linked devices › Link a device.")}</li>
                      <li>{tr("Tap “Link with phone number instead” and type this code:")}</li>
                    </ol>
                    <span className="wa-code mono">{st.code}</span>
                  </div>
                ) : (
                  <div className="mrow wa-qr-box">
                    <div className="pair-qr">
                      <QrCode text={st.qrText} src={st.qr} size={220} skeleton="pair-qr-skel-lg" alt={tr("WhatsApp link QR code")} />
                    </div>
                    <ol className="wa-steps">
                      <li>{tr("Open the second WhatsApp (WhatsApp Business), not your own.")}</li>
                      <li>{tr("Settings › Linked devices › Link a device.")}</li>
                      <li>{tr("Scan this code. This page turns to “Linked” by itself.")}</li>
                    </ol>
                  </div>
                )}
                <SetRow label="">
                  <Button variant="ghost" size="sm" onClick={() => void run(api.whatsappUnlink())} disabled={busy}>
                    {tr("Cancel")}
                  </Button>
                </SetRow>
              </>
            )}
            {st.error && <Notice tone="danger" inline as="p" className="mrow">{serverText(st.error)}</Notice>}
          </SetGroup>
          )}
        </>
      )}

      {!st.line && linked && <ShareLine number={st.number} />}

      {!st.line && (linked || st.allow.length > 0) && (
        <AllowList
          allow={st.allow}
          busy={busy}
          add={add}
          setAdd={setAdd}
          onSave={async (list) => {
            if (await saveAllow(list)) setAdd("");
          }}
        />
      )}
      {error && <Notice tone="danger" inline as="p" className="mrow">{error}</Notice>}

      <SetGroup
        title={tr("Privacy")}
        foot={tn("Linking uses the WhatsApp Web protocol through an unofficial library (Baileys), not a WhatsApp business API. WhatsApp may limit or block numbers that act like bots, so use a number of its own, not your main one. The link keys and the chat log stay on this server, in Taskdesk's data folder. An admin turns WhatsApp off for the whole server with {env}.", { env: <span className="mono">TASKDESK_WHATSAPP=off</span> })}
      >
        <SetRow label={tr("Agent's folder for this chat")} tip={tr("Where the chat agent keeps its notes (threads.md, reminders); change it with `notes` in the WhatsApp config.json")}>
          <span className="mono">{st.notes}</span>
        </SetRow>
      </SetGroup>
    </>
  );
}

function AllowList({ allow, busy, add, setAdd, onSave }: { allow: string[]; busy: boolean; add: string; setAdd: (v: string) => void; onSave: (list: string[]) => void }) {
  const tr = useT();
  const submit = () => {
    const v = add.trim();
    if (v) onSave([...allow, v]);
  };
  return (
    <SetGroup title={tr("Who may write to the assistant")} foot={allow.length ? undefined : tr("Nobody yet: add your own WhatsApp number, with the country code.")}>
      {allow.map((n) => (
        <SetRow key={n} label={<span className="mono">+{n}</span>}>
          <Button variant="ghost" size="sm" onClick={() => onSave(allow.filter((x) => x !== n))} disabled={busy} tip={tr("Remove this number")}>
            {tr("Remove")}
          </Button>
        </SetRow>
      ))}
      <SetRow label={tr("Add a number")}>
        <Input
          className="set-input"
          value={add}
          onChange={(e) => setAdd(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder="+1 555 0100"
          inputMode="tel"
          aria-label={tr("Add a number")}
          spellCheck={false}
          data-testid="wa-allow-input"
        />
        <Button size="sm" onClick={submit} disabled={busy || !add.trim()}>
          {tr("Add")}
        </Button>
      </SetRow>
    </SetGroup>
  );
}

/** Shared server: give another person of this server a one-time code (24 h) to use this number with their own agent.
 *  Only here, the person's own click: the server refuses agents (a code lets a number into someone's agent). */
function ShareLine({ number }: { number: string | null }) {
  const tr = useT();
  const tn = useTN();
  const others = (getMe().people ?? []).filter((p) => p.id !== getMe().person);
  const [who, setWho] = useState("");
  const [made, setMade] = useState<{ person: string; code: string; until: number } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (!others.length) return null;
  const make = () => {
    if (!who) return;
    setBusy(true);
    setErr("");
    api
      .whatsappInvite(who)
      .then((r) => setMade({ person: who, ...r }))
      .catch((e) => setErr((e as Error).message))
      .finally(() => setBusy(false));
  };
  const name = (id: string) => others.find((p) => p.id === id)?.name ?? id;
  return (
    <SetGroup title={tr("Share this number")} note={tr("Another person of this server writes to their own agent through your number. Their messages never reach yours.")}>
      <SetRow label={tr("Invite")} tip={tr("Makes a one-time code, valid 24 h. They send it from their own WhatsApp to this number.")}>
        <Select value={who} onChange={setWho} ariaLabel={tr("Person to invite")} disabled={busy} placeholder={tr("Pick a person")} options={others.map((p) => ({ value: p.id, label: p.name }))} />
        <Button size="sm" onClick={make} disabled={busy || !who}>
          {tr("Make code")}
        </Button>
      </SetRow>
      {made && (
        <SetRow label={tr("Code for {name}", { name: name(made.person) })} status={tr("Valid until {when}", { when: new Date(made.until).toLocaleString(uiLocale()) })}>
          <span className="mono" data-testid="wa-invite-code">{made.code}</span>
          <span className="muted">
            {number ? tn("They send it from their WhatsApp to {number}.", { number: <span className="mono">+{number}</span> }) : tr("They send it from their WhatsApp to this number.")}
          </span>
        </SetRow>
      )}
      {err && <Notice tone="danger" inline as="p" className="mrow">{err}</Notice>}
    </SetGroup>
  );
}
