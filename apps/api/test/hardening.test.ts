import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { limitAuth } from '../src/routes/auth.routes.js';
import { strictJson } from '../src/services/aiFeedback.service.js';

test('campus authentication isolates accounts while enforcing both ceilings', () => {
  const attempt = (ip: string, email?: string) => limitAuth({ ip, body: { email } } as Request, {} as Response, () => {});
  for (let i = 0; i < 300; i++) attempt('192.0.2.10', `account${i}@example.invalid`);
  assert.throws(() => attempt('192.0.2.10', 'next@example.invalid'), /Too many/);
  for (let i = 0; i < 30; i++) attempt('192.0.2.11', ' SHARED@example.invalid ');
  assert.throws(() => attempt('192.0.2.11', 'shared@example.invalid'), /Too many/);
  assert.doesNotThrow(() => attempt('192.0.2.11', 'another@example.invalid'));
  for (let i = 0; i < 300; i++) attempt('192.0.2.12');
  assert.throws(() => attempt('192.0.2.12'), /Too many/);
});

test('JSON providers try both Gemini models before Groq and reject invalid responses', async () => {
  const original = globalThis.fetch;
  const gemini = process.env.GEMINI_API_KEY; const groq = process.env.GROQ_API_KEY;
  const calls: string[] = [];
  process.env.GEMINI_API_KEY = 'test-only'; process.env.GROQ_API_KEY = 'test-only';
  globalThis.fetch = async (url) => { calls.push(String(url)); return new Response('{}', { status: 503 }); };
  try {
    await assert.rejects(strictJson(z.object({ value: z.string() }), 'Validate response', {}), /No AI provider/);
    assert.equal(calls.length, 3);
    assert.match(calls[0]!, /gemini-2.5-flash-lite:/);
    assert.match(calls[1]!, /gemini-2.5-flash:/);
    assert.match(calls[2]!, /groq.*chat\/completions/);
  } finally {
    globalThis.fetch = original;
    if (gemini === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = gemini;
    if (groq === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = groq;
  }
});
