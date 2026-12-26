import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { limitAuth } from '../src/routes/auth.routes.js';
import { generateFeedback, strictJson } from '../src/services/aiFeedback.service.js';
import { auditGithub } from '../src/services/githubAudit.service.js';
import { app } from '../src/index.js';

test('direct deployments use the socket peer for authentication limits', () => {
  if (!process.env.TRUST_PROXY_HOPS && process.env.RENDER !== 'true') assert.equal(app.get('trust proxy'), 0);
});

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
  let groqModel: string | undefined;
  globalThis.fetch = async (url, init) => {
    calls.push(String(url));
    if (String(url).includes('api.groq.com')) groqModel = JSON.parse(String(init?.body)).model;
    return new Response('{}', { status: 503 });
  };
  try {
    await assert.rejects(strictJson(z.object({ value: z.string() }), 'Validate response', {}), /No AI provider/);
    assert.equal(calls.length, 3);
    assert.match(calls[0]!, /gemini-flash-lite-latest:/);
    assert.match(calls[1]!, /gemini-flash-latest:/);
    assert.match(calls[2]!, /groq.*chat\/completions/);
    assert.equal(groqModel, 'openai/gpt-oss-20b');
  } finally {
    globalThis.fetch = original;
    if (gemini === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = gemini;
    if (groq === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = groq;
  }
});

test('feedback uses only supplied project context and rejects invented text when context is missing', async (t) => {
  const original = process.env.GEMINI_API_KEY;
  t.after(() => { if (original === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = original; });
  process.env.GEMINI_API_KEY = 'test-only';
  const inputs: { system: string; evidence: Record<string, unknown> }[] = [];
  const comment = 'The measurements were repeatable.';
  let response = { workedWell: [comment], marksCut: [], nextSteps: [] } as Record<string, unknown>;
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    inputs.push({ system: body.systemInstruction.parts[0].text, evidence: JSON.parse(body.contents[0].parts[0].text) });
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(response) }] } }] });
  });
  const observations = [{ judgeId: 'j', roundNumber: 1, scores: { demo: 80 }, voiceAudioUrl: '', quickTags: [], rawComment: comment }];
  const redact = (value: string) => value;
  const sparse = { winnerGap: {}, problemStatement: '  ' };
  assert.deepEqual(await auditGithub({}), { audit: null, warnings: [] });
  assert.equal(inputs.length, 0);
  assert.deepEqual((await generateFeedback('event', observations, sparse, redact)).feedback.workedWell, [comment]);
  const { system, evidence } = inputs[0]!;
  assert.match(system, /Never invent, guess, or mention a problem statement or project title that was not provided/);
  for (const key of ['Problem Statement', 'Project Title', 'GitHub URL']) assert.ok(!Object.hasOwn(evidence, key));
  assert.deepEqual((evidence.observations as typeof observations)[0]?.scores, { demo: 80 });
  response = { ...response, workedWell: ['The project solves a different problem.'] };
  const rejected = await generateFeedback('event', observations, { ...sparse, projectTitle: 'Title only' }, redact);
  assert.equal(rejected.status, 'fallback');
  assert.ok(!JSON.stringify(rejected.feedback).includes('different problem'));
  assert.equal(inputs[1]?.evidence['Project Title'], 'Title only');
  assert.ok(!Object.hasOwn(inputs[1]!.evidence, 'Problem Statement'));
  response = { workedWell: [comment], marksCut: [], nextSteps: [], winningGapSummary: '' };
  const full = { winnerGap: {}, projectTitle: 'Street lighting', problemStatement: 'Which stops need lighting?', githubUrl: 'https://github.com/roster/lighting' };
  assert.equal((await generateFeedback('event', observations, full, redact)).status, 'generated');
  assert.equal(inputs[2]?.evidence['Problem Statement'], full.problemStatement);
  assert.equal(inputs[2]?.evidence['Project Title'], full.projectTitle);
  assert.equal(inputs[2]?.evidence['GitHub URL'], full.githubUrl);
  const suggestion = 'Show the test cases.';
  response = { workedWell: [comment], marksCut: [], nextSteps: [suggestion], sources: {workedWell: ['Mentor guidance']} };
  const attributed = await generateFeedback('event', observations, full, redact, [suggestion]);
  assert.deepEqual(attributed.feedback.sources, {workedWell:['Judge feedback'], marksCut:[], nextSteps:['Mentor guidance']});
});
