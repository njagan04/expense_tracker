import { route, readJson, bad, HttpError } from '../../../lib/api.ts';
import { checkLimit, recordAttempt } from '../../../lib/auth.ts';
import { createToken, hashPassword, verifyPassword } from '../../../lib/crypto.ts';
import { db } from '../../../lib/db.ts';

// POST { current, password }  -> change your own password (needs the current one).
export const POST = route(async (req, _ctx, user) => {
  const b = await readJson(req);
  if (typeof b.password !== 'string' || b.password.length < 8) bad('new password must be at least 8 characters');
  const [u] = await db()`select username, password_hash from users where id = ${user}`;
  if (!u) throw new HttpError(404, 'user not found');

  await checkLimit(u.username); // same limit as login, so this can't be used to guess the password
  const ok = typeof b.current === 'string' && verifyPassword(b.current, u.password_hash);
  await recordAttempt(u.username, ok);
  if (!ok) throw new HttpError(403, 'current password is wrong'); // not 401: that would log the app out

  const hash = hashPassword(b.password);
  await db()`update users set password_hash = ${hash} where id = ${user}`;
  // Other devices are logged out (their token no longer matches); this one gets a fresh token.
  return Response.json({ token: createToken(user, hash) });
});
