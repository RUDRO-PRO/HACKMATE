import { Worker, parentPort, workerData } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { once } from 'node:events';
import mongoose from 'mongoose';
import { Zip, ZipPassThrough } from 'fflate';
import { type Art, renderer } from './renderCertificate.js';
import type { Recipient } from './issuance.service.js';
import { ApiError } from '../middleware/auth.js';

type Input = { art: Art; rows: Recipient[] };
export const archives = () =>
  new mongoose.mongo.GridFSBucket(mongoose.connection.db!, { bucketName: 'certificateArchives' });
type Job = {
  _id: string;
  revision: number;
  total: number;
  completed: number;
  started: Date;
  state: 'running' | 'ready' | 'failed';
  file?: mongoose.Types.ObjectId;
};
export const batches = () => mongoose.connection.collection<Job>('certificateBatches');

async function renderBatch({ art, rows }: Input) {
  const draw = await renderer(art);
  for (const [i, row] of rows.entries()) {
    const { bytes } = await draw(row, true);
    const safe = (row.code + '_' + (row.name || row.team)).replace(/[^\p{L}\p{N}_-]+/gu, '_');
    parentPort!.postMessage({ name: safe + '_' + (i + 1) + '.pdf', bytes });
    await once(parentPort!, 'message');
  }
  parentPort!.close();
}
if (workerData?.certificateBatch) void renderBatch(workerData);

export async function startBatch(id: string, revision: number, input: Input) {
  const job: Job = {
    _id: id,
    revision,
    total: input.rows.length,
    completed: 0,
    state: 'running',
    started: new Date(),
  };
  const old = await batches().findOne({ _id: id });
  if (old?.state === 'running' && Date.now() - old.started.getTime() < 3600000)
    throw new ApiError(409, 'A batch is already running.');
  try {
    const claimed = await batches().replaceOne({ _id: id, ...(old ? { started: old.started } : {}) }, job, {
      upsert: !old,
    });
    if (!claimed.matchedCount && !claimed.upsertedCount) throw new Error();
  } catch {
    throw new ApiError(409, 'Another batch started.');
  }
  const bucket = archives();
  if (old?.file) await bucket.delete(old.file).catch(() => {});
  const filter = { _id: id, started: job.started };
  const out = bucket.openUploadStream(id + '.zip');
  const finished = once(out, 'finish');
  void finished.catch(() => {});
  const work = async () => {
    let url = new URL(import.meta.url);
    // The development entry point runs through tsx. Production workers use compiled JS.
    if (url.pathname.endsWith('.ts')) {
      const runtime = pathToFileURL(createRequire(import.meta.url).resolve('tsx/esm/api'));
      const script =
        'import {tsImport} from ' +
        JSON.stringify(runtime.href) +
        '; await tsImport(' +
        JSON.stringify(url.href) +
        ',' +
        JSON.stringify(url.href) +
        ')';
      url = new URL('data:text/javascript,' + encodeURIComponent(script));
    }
    const worker = new Worker(url, { workerData: { certificateBatch: true, ...input } });
    try {
      const zip = new Zip((err, chunk, last) => {
        if (err) throw err;
        if (last) out.end(chunk);
        else out.write(chunk);
      });
      for (let i = 0; i < input.rows.length; i++) {
        const [{ name, bytes }] = await once(worker, 'message');
        const entry = new ZipPassThrough(name);
        zip.add(entry);
        entry.push(bytes, true);
        if (out.writableNeedDrain) await once(out, 'drain');
        await batches().updateOne(filter, { $inc: { completed: 1 } });
        worker.postMessage('next');
      }
      zip.end();
      await finished;
      await batches().updateOne(filter, { $set: { state: 'ready', file: out.id } });
    } finally {
      await worker.terminate();
    }
  };
  void work()
    .catch(async () => {
      await out.abort().catch(() => {});
      await batches().updateOne(filter, { $set: { state: 'failed' } });
    })
    .catch(() => {});
  return job;
}
