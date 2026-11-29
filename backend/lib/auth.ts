import { HttpError } from './api.ts';
import { db } from './db.ts';

const MAX_FAILS = 5; // per key, per 15 minutes

// Throws 429 after too many recent failures for this key (a username, or 'signup'),
// saying how long until the oldest of those failures expires.
export async function checkLimit(key: string) {
  const [{ fails, oldest }] = await db()`
    select count(*)::int as fails, min(at) as oldest from login_attempts
    where username = ${key} and not ok and at > now() - interval '15 minutes'`;
  if (fails < MAX_FAILS) return;
  const mins = Math.max(1, Math.ceil((new Date(oldest).getTime() + 15 * 60_000 - Date.now()) / 60_000));
  throw new HttpError(429, `Too many attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
}

export async function recordAttempt(key: string, ok: boolean) {
  await db()`insert into login_attempts (username, ok) values (${key}, ${ok})`;
  await db()`delete from login_attempts where at < now() - interval '1 day'`;
}

export const normUsername = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
