import { route, readJson, toId, bad, HttpError } from '../../../lib/api.ts';
import { db } from '../../../lib/db.ts';

const nameOf = (v: unknown) =>
  typeof v === 'string' && v.trim() && v.trim().length <= 40 ? v.trim() : bad('name must be 1-40 chars');

// List comes from GET /api/summary.
// POST { name, kind?, parent_id? }  kind: 'expense' (default) or 'income'; parent_id makes it a subcategory.
export const POST = route(async (req, _ctx, user) => {
  const b = await readJson(req);
  const name = nameOf(b.name);
  let kind = b.kind ?? 'expense';
  let parent: number | null = null;
  if (b.parent_id != null) {
    parent = toId(b.parent_id, 'parent_id');
    const [p] = await db()`select kind, parent_id from categories where id = ${parent} and user_id = ${user}`;
    if (!p) throw new HttpError(404, 'category not found');
    if (p.parent_id) bad('subcategories can only go one level deep');
    kind = p.kind; // a subcategory always belongs to its parent's list
  }
  if (kind !== 'expense' && kind !== 'income') bad('kind must be expense or income');
  const [row] = await db()`
    insert into categories (user_id, kind, name, parent_id) values (${user}, ${kind}, ${name}, ${parent})
    returning id, name, kind, parent_id`;
  return Response.json(row, { status: 201 });
});

// PATCH { id, name }  rename
export const PATCH = route(async (req, _ctx, user) => {
  const b = await readJson(req);
  const rows = await db()`update categories set name = ${nameOf(b.name)} where id = ${toId(b.id, 'id')} and user_id = ${user} returning id`;
  if (!rows.length) throw new HttpError(404, 'category not found');
  return Response.json(rows[0]);
});

// DELETE ?id=3  (its subcategories go too; entries keep existing without a category)
export const DELETE = route(async (req, _ctx, user) => {
  const id = toId(Number(new URL(req.url).searchParams.get('id')), 'id');
  await db()`delete from categories where id = ${id} and user_id = ${user}`;
  return new Response(null, { status: 204 });
});
