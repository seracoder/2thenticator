// QR helpers: capture the visible tab, decode (optionally a cropped region) with jsQR.
import jsQR from 'jsqr';

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export async function captureVisibleTab(): Promise<string> {
  if (typeof chrome === 'undefined' || !chrome.tabs?.captureVisibleTab) {
    throw new Error('Screen capture requires the extension context');
  }
  const dataUrl = await chrome.tabs.captureVisibleTab(chrome.windows.WINDOW_ID_CURRENT, { format: 'png' });
  if (!dataUrl) throw new Error('Could not capture the screen (try a normal web page)');
  return dataUrl;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image'));
    img.src = src;
  });
}

/** Decodes a QR from a data URL; crop coordinates are in natural image pixels. */
export async function decodeQr(src: string, crop?: CropRect): Promise<string | null> {
  const img = await loadImage(src);
  const sx = crop ? Math.max(0, crop.x) : 0;
  const sy = crop ? Math.max(0, crop.y) : 0;
  const sw = crop ? Math.min(img.naturalWidth - sx, crop.w) : img.naturalWidth;
  const sh = crop ? Math.min(img.naturalHeight - sy, crop.h) : img.naturalHeight;
  if (sw <= 0 || sh <= 0) return null;

  const scale = Math.max(1, Math.min(3, 480 / Math.max(sw, sh)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const result = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'attemptBoth' });
  return result?.data ?? null;
}
