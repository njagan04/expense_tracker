import { File, Paths } from 'expo-file-system';
import type { Entry, Summary } from './api';

// Offline support, invisible to the user:
//  - every successful GET is saved, so screens show the last copy without internet;
//  - entry changes made offline are applied to that copy right away (so they show up as usual)
//    and wait in a queue that is sent, in order, as soon as the server is reachable again.
// Files live in the app's private documents folder (other apps can't read them).

export type Queued = { method: string; path: string; body?: any; tempId?: number };

const file = (name: string) => new File(Paths.document, name);

async function load<T>(name: string, fallback: T): Promise<T> {
  try {
    const f = file(name);
    return f.exists ? JSON.parse(await f.text()) : fallback;
  } catch {
    return fallback;
  }
}

async function save(name: string, value: unknown) {
  try {
    const f = file(name);
    if (!f.exists) f.create();
    await f.write(JSON.stringify(value));
  } catch {}
}

// --- Saved copies of GET responses, keyed by path ---

const CACHE = 'offline_cache.json';
let cache: Record<string, any> | null = null;
const getCache = async () => (cache ??= await load<Record<string, any>>(CACHE, {}));

export async function cached<T>(path: string): Promise<T | undefined> {
  return (await getCache())[path];
}

export async function remember(path: string, data: unknown) {
  (await getCache())[path] = data;
  await save(CACHE, cache);
}

// --- Queue of entry changes waiting for the internet ---

const QUEUE = 'offline_queue.json';
let queue: Queued[] | null = null;

export const pending = async () => (queue ??= await load<Queued[]>(QUEUE, []));
export const waitingCount = () => queue?.length ?? 0;

export async function editQueue(fn: (q: Queued[]) => Queued[]) {
  queue = fn(await pending());
  await save(QUEUE, queue);
}

// A different person logging in on this phone must never see or send the previous one's data.
export async function clearOffline() {
  cache = {};
  queue = [];
  await save(CACHE, cache);
  await save(QUEUE, queue);
}

// Id for an entry made on this phone, so a retried upload is never saved twice.
export const clientId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
// Entries made offline get a negative id until the server gives them a real one.
export const tempId = () => -Date.now();

// --- Applying an offline change to the saved copies ---

const signOf = (e: Pick<Entry, 'type'>) => (e.type === 'income' || e.type === 'repay' ? 1 : -1);

// Adds (sign 1) or removes (sign -1) an entry's effect on the saved balances and people totals.
function effect(summary: Summary, e: Entry, sign: 1 | -1) {
  const acc = (id: number | null) => summary.accounts.find((a) => a.id === id);
  const from = acc(e.account_id);
  if (from) from.balance += sign * signOf(e) * e.amount;
  if (e.type === 'transfer') {
    const to = acc(e.to_account_id);
    if (to) to.balance += sign * e.amount;
  }
  const p = e.person ? summary.people.find((x) => x.name.toLowerCase() === e.person!.toLowerCase()) : undefined;
  if (p) {
    if (e.type === 'lend') { p.owes += sign * e.amount; p.lent += sign * e.amount; }
    if (e.type === 'repay') p.owes -= sign * e.amount;
    if (e.type === 'expense') p.sent += sign * e.amount;
    p.entries += sign;
  }
}

// Builds an Entry from what the form sends, filling in names from the saved summary.
function toEntry(summary: Summary | undefined, body: any, id: number): Entry {
  const name = (list: { id: number; name: string }[] | undefined, v: number | null) => list?.find((x) => x.id === v)?.name ?? null;
  return {
    id, date: body.date, type: body.type, amount: body.amount,
    account_id: body.account_id, account: name(summary?.accounts, body.account_id) ?? '',
    to_account_id: body.to_account_id ?? null, to_account: name(summary?.accounts, body.to_account_id),
    category_id: body.category_id ?? null, category: name(summary?.categories, body.category_id),
    parent_category: name(summary?.categories, summary?.categories.find((c) => c.id === body.category_id)?.parent_id ?? null),
    person: body.person || null, note: body.note || null,
  };
}

// Does a saved entries list (by its query string) include this entry?
function matches(path: string, e: Entry, summary: Summary | undefined) {
  const q = new URLSearchParams(path.split('?')[1] ?? '');
  const month = q.get('month'), acc = q.get('account_id'), cat = q.get('category_id'), person = q.get('person_id');
  if (month && !e.date.startsWith(month)) return false;
  if (acc && Number(acc) !== e.account_id && Number(acc) !== e.to_account_id) return false;
  if (cat && Number(cat) !== e.category_id) return false;
  if (person) {
    const p = summary?.people.find((x) => x.id === Number(person));
    if (!p || p.name.toLowerCase() !== (e.person ?? '').toLowerCase()) return false;
  }
  return true;
}

const byNewest = (a: Entry, b: Entry) => b.date.localeCompare(a.date) || Math.abs(b.id) - Math.abs(a.id);

// method/path as sent to the server: POST /entries, PUT /entries/:id, DELETE /entries/:id.
export async function applyLocally(method: string, path: string, body: any, id: number) {
  const c = await getCache();
  const summary = c['/summary'] as Summary | undefined;
  const lists = Object.keys(c).filter((k) => k === '/entries' || k.startsWith('/entries?'));

  if (method === 'PUT' || method === 'DELETE') {
    let old: Entry | undefined;
    for (const k of lists) {
      old ??= c[k].entries.find((e: Entry) => e.id === id);
      c[k].entries = c[k].entries.filter((e: Entry) => e.id !== id);
    }
    if (old && summary) effect(summary, old, -1);
  }
  if (method === 'POST' || method === 'PUT') {
    const e = toEntry(summary, body, id);
    for (const k of lists) if (matches(k, e, summary)) c[k].entries = [e, ...c[k].entries].sort(byNewest);
    if (summary) effect(summary, e, 1);
  }
  await save(CACHE, cache);
}
