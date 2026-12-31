import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function registerOrganizer(base: string) {
  const credentials = { email: randomUUID() + '@example.org', password: randomUUID() };
  const response = await fetch(base + '/api/auth/organizer/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Organizer', ...credentials }),
  });
  assert.equal(response.status, 201);
  const { data } = await response.json();
  return { id: data.organizer.id as string, token: data.token as string, credentials };
}
