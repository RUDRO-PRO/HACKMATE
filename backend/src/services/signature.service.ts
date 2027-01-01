import mongoose, { type Types } from 'mongoose';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';
import { loadImage } from '@napi-rs/canvas';
import { z } from 'zod';
import { signatureKeys, signatureSize, type Signature } from '../../../packages/shared/src/certificateLayout.js';
import { ApiError } from '../middleware/auth.js';
import { CERTIFICATE_BUCKET, inspectTemplateImage } from './certificate.service.js';

const prefix = 'data:image/png;base64,';
const maxBytes = 500 * 1024;
const percent = z.number().min(0).max(100);
export const signaturesSchema = z.array(z.object({
  key: z.enum(signatureKeys), enabled: z.boolean(),
  xPercent: percent, yPercent: percent, widthPercent: percent.positive(), heightPercent: percent.positive(),
  imageData: z.string().startsWith(prefix).max(prefix.length + Math.ceil(maxBytes/3)*4, 'Signature exceeds 500 KB.'),
}).strict()).max(2).refine(slots => new Set(slots.map(s=>s.key)).size === slots.length, 'Duplicate signature slot.');

type Stored = Omit<Signature,'imageData'> & { fileId: Types.ObjectId };
const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db!, {bucketName:CERTIFICATE_BUCKET});

async function decodeSignature(data: string) {
  const encoded = data.slice(prefix.length);
  const bytes = Buffer.from(encoded,'base64');
  if (bytes.length > maxBytes) throw new ApiError(400,'Signature exceeds 500 KB.');
  try {
    if (bytes.toString('base64') !== encoded || !bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))
      throw new Error();
    const {width,height} = inspectTemplateImage(bytes);
    if (Math.max(width,height)>1200 || !bytes.subarray(-12).equals(Buffer.from('0000000049454e44ae426082','hex')))
      throw new Error();
    const image = await loadImage(bytes);
    if (image.width !== width || image.height !== height) throw new Error();
    return { bytes, ratio: width/height };
  } catch {
    throw new ApiError(400,'Use a valid PNG signature up to 1200 pixels per side.');
  }
}

export async function readSignatures(slots: readonly Stored[] | null = []): Promise<Signature[]> {
  return Promise.all((slots ?? []).map(async s => {
    const bytes = await buffer(bucket().openDownloadStream(s.fileId));
    return {
      key:s.key, enabled:s.enabled, xPercent:s.xPercent, yPercent:s.yPercent,
      widthPercent:s.widthPercent, heightPercent:s.heightPercent, imageData:prefix + bytes.toString('base64'),
    };
  }));
}

export async function previewSignatures(slots: Signature[], template: {width:number; height:number}) {
  return Promise.all((slots ?? []).map(async s => {
    const {ratio} = await decodeSignature(s.imageData);
    return {...s,...signatureSize(s.widthPercent,ratio,template)};
  }));
}

export async function deleteSignatures(slots: readonly {fileId: Types.ObjectId}[] | null = []) {
  await Promise.all((slots ?? []).map(s => bucket().delete(s.fileId).catch(()=>undefined)));
}

// GridFS uploads cannot join a MongoDB transaction. Stage first, then swap the references
// with the layout. Only retire the old files after the layout transaction commits.
export async function stageSignatures(eventId: string, slots: Signature[]) {
  const staged: (Stored & {ratio:number})[] = [];
  try {
    for (const {imageData, ...placement} of slots) {
      const {bytes,ratio} = await decodeSignature(imageData);
      const upload = bucket().openUploadStream(eventId+'-'+placement.key+'.png', {
        metadata:{hackathonId:new mongoose.Types.ObjectId(eventId),contentType:'image/png'},
      });
      staged.push({...placement, fileId:upload.id, ratio});
      await pipeline(Readable.from(bytes),upload);
    }
    return staged;
  } catch (error) {
    await deleteSignatures(staged);
    throw error;
  }
}
