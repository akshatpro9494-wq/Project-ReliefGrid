import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { Camera, Download, QrCode, Search, Upload, X } from 'lucide-react';
import { isValidOpaqueQrToken } from '../domain/qr';
import type { Consignment } from '../domain/types';

interface QrModalProps {
  mode: 'generate' | 'scan';
  consignment?: Consignment | null;
  onClose: () => void;
  onDetectedToken?: (token: string, method: 'qr_camera' | 'manual_code') => void;
}

export function QrConsignmentModal({ mode, consignment, onClose, onDetectedToken }: QrModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [manualInput, setManualInput] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanHint, setScanHint] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (mode !== 'generate' || !consignment) return;
    let cancelled = false;
    QRCode.toDataURL(consignment.qrToken, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 240,
      color: { dark: '#101C28', light: '#F2F5F7' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [mode, consignment]);

  const stopCamera = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const startCamera = async () => {
    setCameraError(null);
    setScanHint(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera API unavailable in this browser context. Use image upload or manual code entry below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play();
      }
      const tick = () => {
        const v = videoRef.current;
        const c = canvasRef.current;
        if (!v || !c || v.readyState < 2) {
          rafRef.current = requestAnimationFrame(tick);
          return;
        }
        c.width = v.videoWidth;
        c.height = v.videoHeight;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.drawImage(v, 0, 0, c.width, c.height);
          const imgData = ctx.getImageData(0, 0, c.width, c.height);
          const decoded = jsQR(imgData.data, imgData.width, imgData.height);
          if (decoded?.data) {
            const cleaned = decoded.data.trim();
            stopCamera();
            onDetectedToken?.(cleaned, 'qr_camera');
            return;
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      setCameraError('Camera permission denied or no rear camera detected. Enter the opaque rgc_ token manually below.');
    }
  };

  const handleImageUpload = async (file: File) => {
    setCameraError(null);
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Invalid image'));
        el.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(data.data, data.width, data.height);
      if (decoded?.data) {
        onDetectedToken?.(decoded.data.trim(), 'qr_camera');
      } else {
        setScanHint('No QR code detected in the uploaded image. Try a sharper frame or manual token lookup.');
      }
    } catch {
      setScanHint('Could not read the selected image file.');
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualInput.trim();
    if (!trimmed) return;
    if (!isValidOpaqueQrToken(trimmed) && !trimmed.startsWith('sim_cns_') && !trimmed.startsWith('cns_')) {
      setScanHint('Expected an opaque consignment token (rgc_...) or consignment ID.');
      return;
    }
    onDetectedToken?.(trimmed, 'manual_code');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'generate' ? 'Consignment QR Label' : 'Scan Consignment QR'}
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
    >
      <div className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md max-w-md w-full p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <QrCode className="w-4 h-4 text-[var(--field-amber)]" />
            <h2 className="font-display font-semibold text-base text-[var(--field-ink)]">
              {mode === 'generate' ? 'Opaque Consignment QR Label' : 'Scan / Verify Consignment QR'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Close QR dialog"
            className="p-1 rounded text-[var(--field-muted)] hover:bg-[var(--field-active)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode === 'generate' && consignment ? (
          <div className="space-y-4 text-center">
            <div className="bg-[var(--field-surface)] rounded-md p-4 inline-block mx-auto">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code for ${consignment.qrToken}`}
                  className="w-56 h-56 block"
                />
              ) : (
                <div className="w-56 h-56 flex items-center justify-center text-xs text-[#101C28]">
                  Generating QR…
                </div>
              )}
            </div>
            <div className="text-left bg-[var(--field-bg)] rounded-md p-3 space-y-1 text-xs border border-[var(--field-border)]">
              <p className="font-mono text-[var(--field-amber)] break-all">{consignment.qrToken}</p>
              <p className="text-[var(--field-ink)]">
                {consignment.consignmentId} · {consignment.dispatchedQty} {consignment.baseUnit}
              </p>
              <p className="text-[var(--field-muted)]">Destination: {consignment.destinationName}</p>
              <p className="text-[11px] text-[var(--field-success)]">
                Zero PII encoded — resolves strictly via authenticated role lookup.
              </p>
            </div>
            {qrDataUrl && (
              <a
                href={qrDataUrl}
                download={`${consignment.consignmentId}-qr.png`}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold hover:brightness-105"
              >
                <Download className="w-3.5 h-3.5" />
                Download QR PNG
              </a>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md overflow-hidden">
              {cameraActive ? (
                <div className="relative">
                  <video ref={videoRef} playsInline muted className="w-full h-52 object-cover" />
                  <canvas ref={canvasRef} className="hidden" />
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="absolute bottom-2 right-2 px-2.5 py-1 rounded bg-[var(--field-bg)] text-xs text-[var(--field-ink)] border border-[var(--field-border)] cursor-pointer"
                  >
                    Stop camera
                  </button>
                </div>
              ) : (
                <div className="p-5 flex flex-col items-center gap-3 text-center">
                  <Camera className="w-7 h-7 text-[var(--field-muted)]" />
                  <p className="text-xs text-[var(--field-muted)]">
                    Use rear camera or webcam to scan an opaque <span className="font-mono text-[var(--field-ink)]">rgc_</span> label.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Start Camera
                    </button>
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--field-border)] text-xs text-[var(--field-ink)] hover:bg-[var(--field-active)] cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      Decode Image
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleImageUpload(f);
                        }}
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>

            {cameraError && <p className="text-xs text-[var(--field-amber)] leading-snug">{cameraError}</p>}
            {scanHint && <p className="text-xs text-[var(--field-danger)] leading-snug">{scanHint}</p>}

            <form onSubmit={handleManualSubmit} className="space-y-2">
              <label htmlFor="manual-qr-code" className="block text-xs font-medium text-[var(--field-muted)]">
                Manual identifier fallback
              </label>
              <div className="flex gap-2">
                <input
                  id="manual-qr-code"
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder="rgc_... or sim_cns_01"
                  className="flex-1 bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-3 py-2 text-xs font-mono text-[var(--field-ink)] placeholder:text-[var(--field-muted)]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[var(--field-active)] border border-[var(--field-border)] text-xs font-medium text-[var(--field-ink)] hover:bg-[var(--field-inset)] cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  Lookup
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
