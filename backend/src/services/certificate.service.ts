import { createHash, createHmac } from 'node:crypto';
import { teamMembers } from '../../../packages/shared/src/teamMetadata.js';
import { z } from 'zod';
import { certificateFonts, CERTIFICATE_FIELD_KEYS } from '../../../packages/shared/src/constants.js';
import { ApiError, jwtSecret } from '../middleware/auth.js';

export const CERTIFICATE_BUCKET = 'certificateTemplates';
export const MAX_TEMPLATE_BYTES = 32 * 1024 * 1024;

export const certificateFieldKeySchema = z.enum(CERTIFICATE_FIELD_KEYS);

export const certificateFieldSchema = z.object({
  key: certificateFieldKeySchema, id: certificateFieldKeySchema.optional(),
  enabled: z.boolean(),
  uppercase: z.boolean().optional(), titlecase: z.boolean().optional(), fontSizePct: z.number().positive().max(100).optional(), label: z.string().trim().max(80).optional(),
  awardText: z.string().trim().max(120).optional(),
  xPercent: z.number().min(0).max(100),
  yPercent: z.number().min(0).max(100),
  fontSize: z.number().min(6).max(400),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a 6-digit hex color such as #111111'),
  verticalAlign: z.enum(['top','middle','bottom']).optional(),
  align: z.enum(['left', 'center', 'right']),
  fontFamily: z.enum(['sans-serif','serif','monospace','Custom', ...Object.values(certificateFonts).flat()]).nullish(),
  widthPercent: z.number().min(1).max(100).optional(), heightPercent: z.number().min(1).max(100).optional(),
  maxFontSize: z.number().min(6).max(1000).optional(), minFontSize: z.number().min(1).max(1000).optional(),
  letterSpacing: z.number().min(-10).max(100).optional(), italic: z.boolean().optional(),
  lineHeight: z.number().min(1).max(3).optional(),
  fontWeight: z.enum(['normal', 'bold', '400','500','600','700']),
}).strict();

export const certificateFieldsSchema = z.array(certificateFieldSchema).max(CERTIFICATE_FIELD_KEYS.length)
  .refine((fields) => new Set(fields.map((f) => f.key)).size === fields.length, 'Certificate field keys must be unique');

export type CertificateField = z.infer<typeof certificateFieldSchema>;

export { defaultCertificateFields } from '../../../packages/shared/src/constants.js';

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

export function inspectTemplateImage(buffer: Buffer): { contentType: 'image/png' | 'image/jpeg' | 'image/webp'; width: number; height: number } {
  if (!buffer.length || buffer.length > MAX_TEMPLATE_BYTES) {
    throw new ApiError(400, 'Certificate template image must be between 1 byte and 32 MB');
  }
  const png = parsePngDimensions(buffer);
  if (png) return { contentType: 'image/png', ...png };
  const jpeg = parseJpegDimensions(buffer);
  if (jpeg) return { contentType: 'image/jpeg', ...jpeg };
  if (buffer.length >= 30 && buffer.toString('ascii',0,4) === 'RIFF' && buffer.toString('ascii',8,12) === 'WEBP') {
    const type = buffer.toString('ascii',12,16);
    if (type === 'VP8X') return { contentType:'image/webp', width:buffer.readUIntLE(24,3)+1, height:buffer.readUIntLE(27,3)+1 };
    if (type === 'VP8L') {
      const bits = buffer.readUInt32LE(21);
      return {contentType:'image/webp',width:(bits & 16383)+1,height:((bits >>> 14) & 16383)+1};
    }
    if (type === 'VP8 ') return {contentType:'image/webp',width:buffer.readUInt16LE(26)&16383,height:buffer.readUInt16LE(28)&16383};
  }
  throw new ApiError(400, 'Upload a valid PNG, JPEG or WebP image.');
}

export function serializeTemplateMetadata(template: {
  fileId?: unknown;
  layoutSavedAt?: Date | null | undefined;
  contentType: 'image/png' | 'image/jpeg' | 'image/webp';
  originalName: string;
  width: number;
  height: number;
  fields: readonly unknown[];
} | null | undefined) {
  if (!template) return null;
  return {
    layoutVersion: createHash('sha256').update(JSON.stringify([template.fileId, template.layoutSavedAt])).digest('hex'),
    contentType: template.contentType,
    originalName: template.originalName,
    width: template.width,
    height: template.height,
    fields: template.fields,
  };
}

export function certificateRecipients(team: { _id: { toString(): string }; name: string; participants?: { fullName: string; status: string; isEligible: boolean }[] | null | undefined; members?: string[] | null | undefined; leaderName?: string | null | undefined }, fileId: string) {
  const names = team.participants?.length
    ? team.participants.filter(p => p.isEligible && p.status === 'active').map(p => p.fullName)
    : teamMembers(team.members, team.leaderName ?? undefined) ?? [];
  return names.map(name => {
    const tag = createHmac('sha256', process.env.TEAM_CREDENTIALS_KEY ?? jwtSecret())
      .update(JSON.stringify(['certificate-v1', team._id.toString(), fileId, team.name, name])).digest('hex').slice(0, 32);
    return { name, id: team._id.toString() + '-' + tag };
  });
}
