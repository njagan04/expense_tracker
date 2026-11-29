import { route } from '../../../lib/api.ts';
import { db } from '../../../lib/db.ts';

// GET -> { announcement } : the latest active message, or null. Public: it is the same for everyone.
export const GET = route(async () => {
  const [a] = await db()`
    select id, title, body, link, link_label, below_version from announcements
    where active order by id desc limit 1`;
  return Response.json({ announcement: a ?? null });
}, { isPublic: true });
