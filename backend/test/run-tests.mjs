import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

let mongo;
try {
  if (!process.env.TEST_MONGO_URI) mongo = await MongoMemoryReplSet.create({ binary: { version: '7.0.14' }, replSet: { count: 1 } });
  const files = (await readdir(new URL('.', import.meta.url))).filter((name) => name.endsWith('.test.ts')).map((name) => `test/${name}`);
  const child = spawn(process.execPath, ['--import', 'tsx', '--test', ...files], {
    stdio: 'inherit', env: { ...process.env, NODE_ENV: 'test', TEST_MONGO_URI: process.env.TEST_MONGO_URI ?? mongo.getUri(), SMTP_HOST: '', GEMINI_API_KEY: '', GROQ_API_KEY: '' },
  });
  process.exitCode = await new Promise((resolve, reject) => { child.on('error', reject); child.on('exit', (code) => resolve(code ?? 1)); });
} finally { if (mongo) await mongo.stop(); }
