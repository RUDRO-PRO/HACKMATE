import { z } from 'zod';
import { CERTIFICATE_FIELD_KEYS } from '../../../../packages/shared/src/constants.js';
import { ApiError } from '../middleware/auth.js';

export const CERTIFICATE_BUCKET = 'certificateTemplates';
export const MAX_TEMPLATE_BYTES = 5 * 1024 * 1024;

export const certificateFieldKeySchema = z.enum(CERTIFICATE_FIELD_KEYS);

export const certificateFieldSchema = z.object({
  key: certificateFieldKeySchema,
  enabled: z.boolean(),
  xPercent: z.number().min(0).max(100),
  yPercent: z.number().min(0).max(100),
  fontSize: z.number().min(6).max(400),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a 6-digit hex color such as #111111'),
  align: z.enum(['left', 'center', 'right']),
  fontWeight: z.enum(['normal', 'bold']),
}).strict();

export const certificateFieldsSchema = z.array(certificateFieldSchema).max(CERTIFICATE_FIELD_KEYS.length)
  .refine((fields) => new Set(fields.map((f) => f.key)).size === fields.length, 'Certificate field keys must be unique');

export type CertificateField = z.infer<typeof certificateFieldSchema>;

export function defaultCertificateFields(baseWidth = 1600): CertificateField[] {
  const scale = Math.max(0.6, Math.min(2.5, baseWidth / 1600));
  const px = (v: number) => Math.round(v * scale);
  return [
    { key: 'eventName', enabled: true, xPercent: 50, yPercent: 28, fontSize: px(32), color: '#111111', align: 'center', fontWeight: 'bold' },
    { key: 'participantName', enabled: true, xPercent: 50, yPercent: 48, fontSize: px(64), color: '#111111', align: 'center', fontWeight: 'bold' },
    { key: 'teamName', enabled: true, xPercent: 50, yPercent: 58, fontSize: px(34), color: '#333333', align: 'center', fontWeight: 'normal' },
    { key: 'projectTitle', enabled: false, xPercent: 50, yPercent: 66, fontSize: px(28), color: '#444444', align: 'center', fontWeight: 'normal' },
    { key: 'problemStatement', enabled: false, xPercent: 50, yPercent: 70, fontSize: px(24), color: '#444444', align: 'center', fontWeight: 'normal' },
    { key: 'track', enabled: false, xPercent: 50, yPercent: 62, fontSize: px(24), color: '#444444', align: 'center', fontWeight: 'normal' },
    { key: 'rank', enabled: false, xPercent: 50, yPercent: 74, fontSize: px(28), color: '#111111', align: 'center', fontWeight: 'bold' },
    { key: 'date', enabled: true, xPercent: 50, yPercent: 83, fontSize: px(24), color: '#555555', align: 'center', fontWeight: 'normal' },
  ];
}

function parsePngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  if (
    buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47 ||
    buf[4] !== 0x0d || buf[5] !== 0x0a || buf[6] !== 0x1a || buf[7] !== 0x0a
  ) return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (!width || !height || width > 20000 || height > 20000) return null;
  return { width, height };
}

function parseJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 < buf.length) {
    while (offset < buf.length && buf[offset] !== 0xff) offset++;
    while (offset < buf.length && buf[offset] === 0xff) offset++;
    if (offset >= buf.length) break;
    const marker = buf[offset]!;
    offset++;
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > buf.length) break;
    const len = buf.readUInt16BE(offset);
    if (len < 2 || offset + len > buf.length) break;
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof && offset + 7 <= buf.length) {
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      if (width > 0 && height > 0 && width <= 20000 && height <= 20000) return { width, height };
      return null;
    }
    offset += len;
  }
  return null;
}

export function inspectTemplateImage(buffer: Buffer): { contentType: 'image/png' | 'image/jpeg'; width: number; height: number } {
  if (!buffer.length || buffer.length > MAX_TEMPLATE_BYTES) {
    throw new ApiError(400, 'Certificate template image must be between 1 byte and 5 MB');
  }
  const png = parsePngDimensions(buffer);
  if (png) return { contentType: 'image/png', ...png };
  const jpeg = parseJpegDimensions(buffer);
  if (jpeg) return { contentType: 'image/jpeg', ...jpeg };
  throw new ApiError(400, 'Certificate template must be a valid PNG or JPEG image');
}

export function serializeTemplateMetadata(template: {
  contentType: 'image/png' | 'image/jpeg';
  originalName: string;
  width: number;
  height: number;
  fields: CertificateField[];
} | null | undefined) {
  if (!template) return null;
  return {
    contentType: template.contentType,
    originalName: template.originalName,
    width: template.width,
    height: template.height,
    fields: template.fields,
  };
}
