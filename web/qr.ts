// What every QR code of the app is drawn with (web/QrCode.tsx draws them). Pure; tested in web/qr.test.ts.

/** Error correction of every QR code on screen: L (7 %). A code on a screen is never torn or dirty, and L needs fewer,
 *  bigger modules (the pairing link 41 → 37 a side, the network invite 49 → 41). */
export const QR_ECC = 'L' as const;
/** The quiet zone around the code, in modules (the QR standard's 4). */
export const QR_MARGIN = 4;

/** A QR code of `text` as an SVG image address: black on pure white, quiet zone included, sharp at any size. */
export async function qrSvgUrl(text: string): Promise<string> {
  const { default: QRCode } = await import('qrcode');
  const svg = await QRCode.toString(text, { type: 'svg', errorCorrectionLevel: QR_ECC, margin: QR_MARGIN });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
