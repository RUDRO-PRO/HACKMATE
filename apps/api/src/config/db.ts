import mongoose from 'mongoose';
import { z } from 'zod';

export async function connectDB(): Promise<void> {
  const uri = z.string().regex(/^mongodb(?:\+srv)?:\/\//).parse(process.env.MONGO_URI);
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
}
