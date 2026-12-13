import { useCallback, useEffect, useRef, useState } from 'react';
import { decodeQr, captureVisibleTab, type CropRect } from '../core/qr';
import { ghostButton, primaryButton } from './Dialog';
import { toast } from '../state/toast';

/**
 * Screenshot/paste/upload + crop + jsQR decoding. Calls onRaw with the decoded QR text; the
 * caller decides what it is (single otpauth:// account, Google Authenticator export, ...).
 */
export function ScanQr({ onRaw }: { onRaw: (raw: string) => void }) {
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [crop, setCrop] = useState<CropRect | null>(null);
  const [selecting, setSelecting] = useState<{ x: number; y: number } | null>(null);
  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const frameRef = useRef<HTMLDivElement>(null);

  const decode = useCallback(
    async (src: string, rect: CropRect | undefined) => {
      setBusy(true);
      try {
        const raw = await decodeQr(src, rect);
        if (!raw) {
          toast(rect ? 'No QR code in the selected area' : 'No QR found - drag a box around it', 'error');
          return false;
        }
        onRaw(raw);
        return true;
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Decode failed', 'error');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [onRaw],
  );

  const capture = async () => {
    setBusy(true);
    try {
      const dataUrl = await captureVisibleTab();
      setImage(dataUrl);
      setCrop(null);
      const found = await decode(dataUrl, undefined);
      toast(found ? 'QR detected!' : 'Drag a box around the QR code', found ? 'success' : 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Capture failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file: File) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const src = String(reader.result);
      setImage(src);
      setCrop(null);
      await decode(src, undefined);
    };
    reader.readAsDataURL(file);
  };

  // Ctrl+V of a screenshot anywhere in the dialog.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.items ?? [])
        .find((it) => it.type.startsWith('image/'))
        ?.getAsFile();
      if (file) {
        e.preventDefault();
        void onFile(file);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decode]);

  const toNatural = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const rect = frameRef.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * natural.w,
      y: ((e.clientY - rect.top) / rect.height) * natural.h,
    };
  };

  return (
    <div className="space-y-3">
      {!image ? (
        <div className="space-y-2">
          <p className="text-[12px] text-ink2">
            Capture the screen with the QR code, paste a screenshot (Ctrl+V), or choose an image file.
          </p>
          <div className="flex gap-2">
            <button className={primaryButton} disabled={busy} onClick={capture}>
              Capture screen
            </button>
            <label className={ghostButton}>
              Choose image
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])}
              />
            </label>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div
            ref={frameRef}
            className="relative max-h-64 cursor-crosshair overflow-hidden rounded-lg border border-line select-none"
            onMouseDown={(e) => {
              const p = toNatural(e);
              setSelecting(p);
              setCrop(null);
            }}
            onMouseMove={(e) => {
              if (!selecting) return;
              const p = toNatural(e);
              setCrop({
                x: Math.min(selecting.x, p.x),
                y: Math.min(selecting.y, p.y),
                w: Math.abs(p.x - selecting.x),
                h: Math.abs(p.y - selecting.y),
              });
            }}
            onMouseUp={() => setSelecting(null)}
          >
            <img
              src={image}
              alt="Screenshot to scan"
              className="pointer-events-none block w-full"
              onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              draggable={false}
            />
            {crop && (
              <div
                className="pointer-events-none absolute border-2 border-accent bg-accent/10"
                style={{
                  left: `${(crop.x / natural.w) * 100}%`,
                  top: `${(crop.y / natural.h) * 100}%`,
                  width: `${(crop.w / natural.w) * 100}%`,
                  height: `${(crop.h / natural.h) * 100}%`,
                }}
              />
            )}
          </div>
          <div className="flex gap-2">
            <button
              className={primaryButton}
              disabled={busy || !crop || crop.w < 8 || crop.h < 8}
              onClick={() => image && crop && void decode(image, crop)}
            >
              Decode selection
            </button>
            <button className={ghostButton} onClick={() => setImage(null)}>
              Retake
            </button>
          </div>
          {!crop && <p className="text-[12px] text-ink3">Tip: drag a tight box around just the QR code.</p>}
        </div>
      )}
    </div>
  );
}
