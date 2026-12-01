import mongoose from 'mongoose';
import { z } from 'zod';
import { ApiError } from '../middleware/auth.js';

let transactionsSupported: boolean | undefined;

export async function requireTransactions(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db || mongoose.connection.readyState !== 1) throw new ApiError(503, 'Database unavailable');
  if (transactionsSupported === undefined) {
    const hello = await db.admin().command({ hello: 1 });
    transactionsSupported = Boolean(hello.setName || hello.msg === 'isdbgrid');
  }
  if (!transactionsSupported) throw new ApiError(503, 'This operation requires MongoDB transactions. Configure a single-node replica set for local development or use MongoDB Atlas. No changes were saved.');
}

export async function withTransaction<T>(work: (session: mongoose.ClientSession) => Promise<T>): Promise<T> {
  await requireTransactions();
  return mongoose.connection.transaction(work);
}

export async function connectDB(): Promise<void> {
  const uri = z.string().regex(/^mongodb(?:\+srv)?:\/\//).parse(process.env.MONGO_URI);
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
  transactionsSupported = undefined;
}
