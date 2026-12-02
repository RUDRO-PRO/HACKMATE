import type { CertificateField, CertificateFieldKey } from './api';

export const ALL_CERTIFICATE_KEYS: CertificateFieldKey[] = [
  'participantName',
  'teamName',
  'eventName',
  'rank',
  'projectTitle',
  'date',
];

export const CERTIFICATE_FIELD_LABELS: Record<CertificateFieldKey, string> = {
  participantName: 'Participant Name',
  teamName: 'Team Name',
  eventName: 'Event Name',
  rank: 'Rank / Percentile',
  projectTitle: 'Project Title',
  date: 'Event Date',
};

export const CERTIFICATE_STRUCTURAL_TAGS: Record<CertificateFieldKey, string> = {
  participantName: '[Participant Name]',
  teamName: '[Team Name]',
  eventName: '[Event Name]',
  rank: '[Rank / Percentile]',
  projectTitle: '[Project Title]',
  date: '[Event Date]',
};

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
    if (!field.enabled) continue;
    const text = values[field.key]?.trim();
    if (!text) continue;
    ctx.fillStyle = field.color;
    ctx.textAlign = field.align;
    ctx.font = `${field.fontWeight === 'bold' ? '700' : '400'} ${field.fontSize}px ${fontFamily}`;
    ctx.fillText(text, (field.xPercent / 100) * width, (field.yPercent / 100) * height);
  }

  return canvas;
}
