import type { CertificateField, CertificateFieldKey } from './api';

export { CERTIFICATE_FIELD_KEYS as ALL_CERTIFICATE_KEYS } from '@hackmate/shared/constants';

export const CERTIFICATE_FIELD_LABELS: Record<CertificateFieldKey, string> = {
  participantName: 'Participant Name',
  teamName: 'Team Name',
  eventName: 'Event Name',
  rank: 'Rank / Percentile',
  projectTitle: 'Project Title',
  problemStatement: 'Problem Statement',
  track: 'Track',
  date: 'Event Date', award: 'Award / Category', verificationId: 'Verification ID', qr: 'Verification QR Code',
};

export function certificateFieldText(field: CertificateField, values: Partial<Record<CertificateFieldKey, string>>): string {
  return field.enabled ? values[field.key]?.trim() ?? '' : '';
}

export function certificateTextLayout(
  ctx: CanvasRenderingContext2D, field: CertificateField, text: string,
  width: number, height: number, family: string,
) {
  family = field.fontFamily ?? family;
  const weight = field.fontWeight === 'bold' ? 700 : 400;
  let size = field.fontSize;
  let x = width * field.xPercent / 100;
  let y = height * field.yPercent / 100;
  ctx.font = `${weight} ${size}px ${family}`;
  if (field.key === 'participantName') {
    const measured = ctx.measureText(text).width;
    size *= Math.min(1, width * 0.94 / Math.max(1, measured), height * 0.9 / size);
    const length = measured * size / field.fontSize;
    const left = field.align === 'right' ? length : field.align === 'center' ? length / 2 : 0;
    x = Math.max(left, Math.min(width - (length - left), x));
    y = Math.max(size / 2, Math.min(height - size / 2, y));
  }
  return { x, y, size, font: `${weight} ${size}px ${family}` };
}

export function loadImageFromBlob(blob: Blob): Promise<{ image: HTMLImageElement; revoke: () => void }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => resolve({ image, revoke: () => URL.revokeObjectURL(url) });
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode certificate template image.'));
    };
    image.src = url;
  });
}

export function renderOfficialCertificateCanvas(
  image: HTMLImageElement,
  template: { width: number; height: number; fields: CertificateField[] },
  values: Record<CertificateFieldKey, string>,
): HTMLCanvasElement {
  const width = image.naturalWidth || template.width;
  const height = image.naturalHeight || template.height;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas export is unavailable in this browser.');

  ctx.drawImage(image, 0, 0, width, height);
  const fontFamily = getComputedStyle(document.body).fontFamily || 'sans-serif';
  ctx.textBaseline = 'middle';

  for (const field of template.fields) {
    const text = certificateFieldText(field, values);
    if (!text) continue;
    ctx.fillStyle = field.color;
    ctx.textAlign = field.align;
    const layout = certificateTextLayout(ctx, field, text, width, height, fontFamily);
    ctx.font = layout.font;
    ctx.fillText(text, layout.x, layout.y);
  }

  return canvas;
}
