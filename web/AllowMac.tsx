// First-start screen "Allow Taskdesk on this Mac": every macOS permission Taskdesk and Cua Driver use, in one place, each
// with its state (checked again every 3 s) and one button. Accessibility, Input Monitoring and Cua Driver's switches open
// the exact System Settings pane with the desktop app's drag helper beside it (electron/allowpanel.cjs); Microphone shows
// macOS' own prompt.
// Nothing blocks: the person may continue with some off; the setup checklist asks again for what is still open.
// Cua Driver is installed only by this screen's Install (or the tour's Next on it), never by the yes before it (#1373).
import { useCallback, useEffect, useState } from 'react';
import { api, type CuaPermissions } from './api.ts';
import { useT } from './i18n.ts';
import { Button, StatusMark } from './ui.tsx';

type Kind = 'accessibility' | 'inputMonitoring' | 'microphone';
type Own = Record<Kind, boolean | null>;
type App = { permissions?: () => Promise<Own | null>; askPermission?: (kind: string) => Promise<boolean> };

// Preview (`?preview=mac` in the address): the screen in any browser tab with sample Mac data, to see and click
// through it without the Mac app. Nothing real is asked or read; without the switch nothing changes.
const preview = typeof location !== 'undefined' && new URLSearchParams(location.search).get('preview') === 'mac';
const sample: Own = { accessibility: true, inputMonitoring: null, microphone: false };
let sampleCua: CuaPermissions = { installed: true, accessibility: true, screenRecording: false };
const previewApp: App = {
  permissions: async () => ({ ...sample }),
  askPermission: async (kind) => {
    if (kind === 'cua') return false; // the preview has no drag helper: Cua Driver's own guide (cuaGrant below)
    if (kind in sample) sample[kind as Kind] = true;
    return true;
  },
};
const app = (): App | undefined => (preview ? previewApp : (window as Window & { taskdeskApp?: App }).taskdeskApp);
const cuaState = (): Promise<CuaPermissions> => (preview ? Promise.resolve({ ...sampleCua }) : api.macPermissions());
// Cua Driver's switches: the desktop app's drag helper next to System Settings (askPermission('cua'), the panel with
// CuaDriver.app to drag into the list); without it (no helper, Cua Driver not on this computer) Cua Driver's own guide.
const cuaAllow = async (): Promise<CuaPermissions> => {
  if (await app()?.askPermission?.('cua').catch(() => false)) return cuaState();
  return cuaGrant();
};
const cuaGrant = (): Promise<CuaPermissions> => {
  if (!preview) return api.cuaGrant();
  sampleCua = { installed: true, accessibility: true, screenRecording: true };
  return Promise.resolve({ ...sampleCua });
};

/** True where this screen has something to show: the Mac app (its own permissions) on a Mac, or the preview. */
export const canAllowMac = () => preview || (navigator.userAgent.includes('Electron') && navigator.userAgent.includes('Mac') && !!app()?.permissions);

type Row = { key: string; label: string; why: string; on: boolean | null; act?: () => void; actLabel?: string; note?: string };

/** `only="computer"`: just computer use (Cua Driver's two permissions), for the tour's yes to computer use. */
export function AllowMac({ only }: { only?: 'computer' } = {}) {
  const tr = useT();
  const [own, setOwn] = useState<Own | null>(null);
  const [cua, setCua] = useState<CuaPermissions | null | 'none'>(null);
  const [notify, setNotify] = useState(typeof Notification === 'undefined' ? null : Notification.permission);

  const load = useCallback(() => {
    // Taskdesk's own switches only where they show: reading Accessibility (AXIsProcessTrusted) alone puts Taskdesk into
    // that list, switched off (#1426). Computer use needs only Cua Driver's two.
    if (only !== 'computer') void app()?.permissions?.().then((o) => setOwn(o)).catch(() => {});
    cuaState().then(setCua).catch(() => setCua('none')); // a desktop app on a server: no Cua Driver here
    if (typeof Notification !== 'undefined') setNotify(Notification.permission);
  }, [only]);
  useEffect(() => {
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [load]);

  const ask = (kind: string) => void app()?.askPermission?.(kind).then(load);
  const rows: Row[] = [
    { key: 'ax', label: tr('Accessibility'), why: tr('Taskdesk pastes dictated text into other apps.'), on: own?.accessibility ?? null, act: () => ask('accessibility') },
    { key: 'im', label: tr('Input Monitoring'), why: tr('Taskdesk sees the fn key, so you can hold it and speak.'), on: own?.inputMonitoring ?? null, act: () => ask('inputMonitoring') },
    { key: 'mic', label: tr('Microphone'), why: tr('Dictation: your voice becomes text on this computer.'), on: own?.microphone ?? null, act: () => ask('microphone') },
    {
      key: 'notify',
      label: tr('Notifications'),
      why: tr('A note when a chat needs you.'),
      on: notify === null ? null : notify === 'granted',
      act: () => void Notification.requestPermission().then((p) => setNotify(p)),
      note: notify === 'denied' ? tr('Blocked: allow Taskdesk in System Settings › Notifications.') : undefined,
    },
  ];
  if (only === 'computer') rows.length = 0;
  if (cua && cua !== 'none') {
    const both = cua.accessibility && cua.screenRecording;
    rows.push({
      key: 'cua',
      label: tr('Computer use (Cua Driver)'),
      why: tr('Agents click and type in apps in the background, never with your mouse. Cua Driver needs Accessibility (press buttons, type) and Screen Recording (see the app).'),
      on: !cua.installed ? false : both,
      act: () => {
        // Install and Allow… are the person's own yes to computer use (the tour's yes alone installs nothing, #1373):
        // computer use on, then the install (the desktop app's, server/installer.ts) or the permission window.
        if (!preview) void api.saveSettings({ features: { computerUse: true } }).catch(() => {});
        if (cua.installed) void cuaAllow().then(setCua).catch(() => {});
        else if (!preview) void api.install(['cua']).catch(() => {});
      },
      actLabel: cua.installed ? tr('Allow…') : tr('Install'),
      note: !cua.installed ? tr('Not on this computer yet: Install puts Cua Driver here (about a minute), then Allow… asks for its two switches.') : both ? undefined : !cua.accessibility && !cua.screenRecording ? tr('Still off: Accessibility and Screen Recording. The Allow window shows each switch.') : tr('Still off: {what}. The Allow window shows each switch.', { what: cua.accessibility ? tr('Screen Recording') : tr('Accessibility') }),
    });
  }

  if (only === 'computer' && cua === 'none')
    rows.push({ key: 'cua', label: tr('Computer use (Cua Driver)'), why: tr('Agents click and type in apps in the background with Cua Driver.'), on: false, note: tr('Taskdesk could not check Cua Driver permissions. It will try again automatically.') });

  return (
    <ul className="tour-checks">
      {rows.map((r) => (
        <li key={r.key} className={`tour-check ${r.on ? 'ok' : r.on === null ? 'warn' : 'bad'}`}>
          <span className="tour-check-mark"><StatusMark state={r.on ? 'ok' : r.on === null ? 'idle' : 'error'} size={20} /></span>
          <span className="tour-check-text">
            <b>{r.label}</b>
            <span>{r.why}</span>
            {!r.on && r.note && <span className="tour-fix">{r.note}</span>}
          </span>
          {!r.on && r.act && (
            <Button className="tour-check-act" onClick={r.act}>
              {r.actLabel ?? tr('Allow')}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
