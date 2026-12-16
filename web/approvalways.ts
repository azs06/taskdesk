// Which way an approval card names (Mac.tsx SiteLoginRequests): the way that works on this device first. A request
// this computer can approve (`onMac`: its Touch ID / Windows Hello dialog opens it) never tells the person to take out
// their phone in the desktop app; "phone" only when there is no way here.
import type { ClientOs } from './device.ts';

export type ApprovalWays = {
  /** The computer's button, or null when the computer cannot approve this request. */
  computer: 'Approve with Touch ID' | 'Approve with Windows Hello' | 'Approve' | null;
  /** Whether the "Open on phone" button shows. */
  phone: boolean;
};

export function approvalWays(onMac: boolean, inDesktopApp: boolean, os: ClientOs): ApprovalWays {
  if (!onMac) return { computer: null, phone: true };
  // In the desktop app the computer's own dialog is the way: no phone button next to it.
  if (inDesktopApp) return { computer: os === 'mac' ? 'Approve with Touch ID' : os === 'windows' ? 'Approve with Windows Hello' : 'Approve', phone: false };
  // In a browser the dialog opens on the person's computer, which may not be this device: both ways stay.
  return { computer: 'Approve', phone: true };
}

// Later only removes the global prompt in this window. A replacement must be shown,
// even if the server reuses the id. Keep no request content in browser storage.
export function approvalKey(request: { id: string; createdAt: number; taskId: string; reason: string }) {
  return JSON.stringify([request.id, request.createdAt, request.taskId, request.reason]);
}
