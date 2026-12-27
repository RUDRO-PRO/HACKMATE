'use client';

import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, ImageUp, LoaderCircle, ScanLine, X } from 'lucide-react';
import type { BundleTeam } from '@/lib/api';

interface QrScannerModalProps {
  open: boolean;
  hackathonId: string;
  teams: BundleTeam[];
  onClose: () => void;
  onDetected: (team: BundleTeam) => void;
}

export function resolveTeamFromScan(raw: string, teams: BundleTeam[], hackathonId: string): BundleTeam {
  const value = raw.trim();
  if (!value || value.length > 2048) {
    throw new Error('This QR code is not a valid table payload.');
  }

  if (value.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new Error('Could not parse QR JSON payload.');
    }
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Invalid QR payload object.');
    }
    const payload = parsed as { hackathonId?: unknown; teamId?: unknown; teamCode?: unknown };
    if (typeof payload.hackathonId === 'string' && payload.hackathonId !== hackathonId) {
      throw new Error('This table QR belongs to a different hackathon.');
    }
    if (typeof payload.teamId === 'string') {
      const byId = teams.find((t) => t.id === payload.teamId);
      if (byId) return byId;
    }
    if (typeof payload.teamCode === 'string') {
      const code = payload.teamCode.trim().toUpperCase();
      const byCode = teams.find((t) => t.teamCode.toUpperCase() === code);
      if (byCode) return byCode;
    }
    throw new Error('Table not found in this event.');
  }

  if (/^(https?:\/\/|\/)/i.test(value) || /[?&](e|t)=/i.test(value)) {
    let url: URL;
    try {
      const normalized = /^(https?:\/\/|\/)/i.test(value) ? value : `/?${value.replace(/^[?&]/, '')}`;
      url = new URL(normalized, 'https://hackmate.local');
    } catch {
      throw new Error('Could not parse QR URL payload.');
    }
    const eventParam = url.searchParams.get('e')?.trim();
    if (eventParam && eventParam !== hackathonId) {
      throw new Error('This table QR belongs to a different hackathon.');
    }
    const teamParam = url.searchParams.get('t')?.trim();
    if (teamParam) {
      const upperTeam = teamParam.toUpperCase();
      const byCode = teams.find((t) => t.teamCode.toUpperCase() === upperTeam);
      if (byCode) return byCode;
      const byId = teams.find((t) => t.id === teamParam);
      if (byId) return byId;
      const lowerTeam = teamParam.toLowerCase();
      const byTable = teams.find((t) => t.tableNumber.trim().toLowerCase() === lowerTeam);
      if (byTable) return byTable;
    }
    throw new Error('Table not found in this event.');
  }

  const upper = value.toUpperCase();
  const byCode = teams.find((t) => t.teamCode.toUpperCase() === upper);
  if (byCode) return byCode;

  const lower = value.toLowerCase();
  const byTable = teams.find((t) => t.tableNumber.trim().toLowerCase() === lower);
  if (byTable) return byTable;

  throw new Error(`No team matched "${value}".`);
}

export default function QrScannerModal({ open, hackathonId, teams, onClose, onDetected }: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [manualValue, setManualValue] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let rafId = 0;
    let lastTick = 0;

    const stopCamera = (): void => {
      if (rafId) cancelAnimationFrame(rafId);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };

    const startCamera = async (): Promise<void> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera API is unavailable in this browser (HTTPS required on mobile). Upload a photo or type the Team ID / Room label below.');
        return;
      }
      setStarting(true);
      setError('');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setStarting(false);

        const tick = (now: number): void => {
          if (cancelled) return;
          if (now - lastTick >= 120 && video.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA) {
            lastTick = now;
            const canvas = canvasRef.current;
            if (canvas && video.videoWidth > 0 && video.videoHeight > 0) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const decoded = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
                if (decoded?.data) {
                  try {
                    const matched = resolveTeamFromScan(decoded.data, teams, hackathonId);
                    stopCamera();
                    onDetected(matched);
                    return;
                  } catch (reason) {
                    setError(reason instanceof Error ? reason.message : 'Invalid QR code.');
                  }
                }
              }
            }
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch {
        if (!cancelled) {
          setStarting(false);
          setError('Camera permission denied or unavailable. Upload a QR photo or enter the Team ID / Room label below.');
        }
      }
    };

    void startCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, hackathonId, teams, onDetected]);

  async function scanImageFile(file?: File): Promise<void> {
    if (!file) return;
    setError('');
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');
      ctx.drawImage(bitmap, 0, 0);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
      if (!decoded?.data) throw new Error('No QR code detected in that image.');
      const matched = resolveTeamFromScan(decoded.data, teams, hackathonId);
      onDetected(matched);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not decode QR image.');
    }
  }

  function submitManual(): void {
    setError('');
    try {
      const matched = resolveTeamFromScan(manualValue, teams, hackathonId);
      setManualValue('');
      onDetected(matched);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No matching team found.');
    }
  }

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-scanner-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
    >
      <div className="panel w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-2xl rounded-b-none border-b-0 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-card sm:border-b-2 sm:p-5">
        <div className="sticky top-0 z-10 -mx-4 -mt-4 mb-4 flex items-center justify-between gap-3 border-b-2 border-[#111111] bg-white px-4 py-3 sm:static sm:m-0 sm:mb-4 sm:border-0 sm:bg-transparent sm:p-0">
          <div className="flex items-center gap-2">
            <Camera size={18} className="text-[#111111]" />
            <h2 id="qr-scanner-title" className="text-base font-extrabold text-[#111111]">Scan Table QR</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Close QR scanner" aria-label="Close QR scanner"
            className="grid min-h-[44px] min-w-[44px] place-items-center rounded-full border-2 border-[#111111] bg-raised text-[#111111] hover:bg-[#FFF3EC] sm:min-h-[36px] sm:min-w-[36px]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="relative mx-auto aspect-square w-full max-w-[320px] overflow-hidden rounded-xl border-2 border-[#111111] bg-surface">
          <video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-cover" />
          <canvas ref={canvasRef} className="hidden" />
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="flex h-48 w-48 items-center justify-center rounded-2xl border-2 border-[#F15A14] shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]">
              {starting ? (
                <LoaderCircle size={28} className="animate-spin text-white" />
              ) : (
                <ScanLine size={28} className="text-white/90" />
              )}
            </div>
          </div>
        </div>

        {error && <p role="alert" className="error mt-3 text-xs">{error}</p>}

        <div className="mt-4 space-y-3">
          <div className="flex gap-2">
            <input
              aria-label="Enter Team ID or Room / Table manually"
              value={manualValue}
              onChange={(e) => setManualValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitManual();
                }
              }}
              placeholder="Room / Table or Team ID"
              className="min-h-[44px] flex-1 py-2.5 font-sans text-base font-semibold tabular-nums"
            />
            <button type="button" onClick={submitManual} disabled={!manualValue.trim()} className="btn-primary min-h-[44px] px-4 py-2 text-xs">
              Find
            </button>
          </div>

          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="btn min-h-[44px] w-full py-2 text-xs"
          >
            <ImageUp size={15} />
            Scan from Photo / Image
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => {
              void scanImageFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </div>
    </div>
  );
}
