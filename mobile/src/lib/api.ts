import { Alert } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { applyLocally, cached, clearOffline, clientId, editQueue, pending, remember, tempId, waitingCount } from './offline';

const BASE = process.env.EXPO_PUBLIC_API_URL;
const TOKEN_KEY = 'session_token';

export type EntryType = 'expense' | 'income' | 'transfer' | 'lend' | 'repay';
export type Account = { id: number; name: string; balance: number; opening_balance: number };
// parent_id set = a subcategory (one level deep), e.g. Food -> Lunch.
export type Category = { id: number; name: string; kind: 'expense' | 'income'; parent_id: number | null };
export type Person = { id: number; name: string; owes: number; lent: number; sent: number; entries: number };
export type Summary = { accounts: Account[]; people: Person[]; categories: Category[] };
export type Entry = {
  id: number;
  date: string;
  type: EntryType;
  amount: number;
  account_id: number;
  account: string;
  to_account_id: number | null;
  to_account: string | null;
  category_id: number | null;
  category: string | null;
  parent_category: string | null; // set when category is a subcategory
  person: string | null;
  note: string | null;
};

const NAME_KEY = 'user_name';
const USERNAME_KEY = 'user_login';

let token: string | null = null;
let name = '';
let username = '';
let onLogout = () => {};

export const setLogoutListener = (fn: () => void) => (onLogout = fn);

// Display name of the logged-in user (shown in the greeting and settings).
export const userName = () => name;
export { waitingCount };
// Username of the last login, so unlocking with the password needs only the password.
export const lastUsername = () => username;

export async function loadToken() {
  token = await SecureStore.getItemAsync(TOKEN_KEY);
  name = (await SecureStore.getItemAsync(NAME_KEY)) ?? '';
  username = (await SecureStore.getItemAsync(USERNAME_KEY)) ?? '';
  return token;
}

// path: '/login' { username, password }  or  '/signup' { name, username, password, code }
export async function login(path: '/login' | '/signup', body: Record<string, string>) {
  const r = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error ?? `Login failed (${r.status})`);
  token = d.token as string;
  name = d.name as string;
  const who = body.username.trim().toLowerCase();
  // Someone else logging in on this phone: forget the previous person's saved data and queue.
  if (who !== username) await clearOffline();
  username = who;
  await SecureStore.setItemAsync(TOKEN_KEY, token);
  await SecureStore.setItemAsync(NAME_KEY, name);
  await SecureStore.setItemAsync(USERNAME_KEY, username);
}

// After a password change the server issues a new token (the old one stops working).
export async function saveToken(t: string) {
  token = t;
  await SecureStore.setItemAsync(TOKEN_KEY, t);
}

// Log out from Settings: upload what is waiting if possible, then remove this phone's saved copy.
export async function signOut() {
  await sync();
  await clearOffline();
  await logout();
}

// Session ended (also used when the server says the session expired; the saved copy is kept for the same user).
export async function logout() {
  token = null;
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  onLogout();
}

// --- Talking to the server, with offline support (see offline.ts) ---

class Unreachable extends Error {}

// When the server was just unreachable, don't make every screen wait to find that out again.
let unreachableAt = 0;
const recentlyOffline = () => Date.now() - unreachableAt < 15_000;

// fetch with a timeout; no internet / no answer in time -> Unreachable.
async function send(path: string, method: string, body?: unknown) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);
  try {
    return await fetch(`${BASE}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch {
    unreachableAt = Date.now();
    throw new Unreachable();
  } finally {
    clearTimeout(timer);
  }
}

// Sends queued offline changes, oldest first. Stops at the first failure to reach the server.
// Sync status for the Home sync button: everything in the database, uploading, or changes still only on this phone.
export type SyncState = 'synced' | 'syncing' | 'pending';
let syncState: SyncState = 'synced';
const syncListeners = new Set<(s: SyncState) => void>();
const setSyncState = (s: SyncState) => { syncState = s; syncListeners.forEach((fn) => fn(s)); };
export const getSyncState = () => syncState;
export const onSyncState = (fn: (s: SyncState) => void) => { syncListeners.add(fn); return () => { syncListeners.delete(fn); }; };

let syncing: Promise<void> | null = null;
export const sync = () => (syncing ??= (async () => {
  if ((await pending()).length) setSyncState('syncing');
  await flush();
})().finally(() => {
  syncing = null;
  setSyncState(waitingCount() ? 'pending' : 'synced');
}));
async function flush() {
  for (;;) {
    const [item] = await pending();
    if (!item || !token) return;
    let r: Response;
    try {
      r = await send(item.path, item.method, item.body);
    } catch {
      return; // still offline; try again later
    }
    if (r.status === 401) return void logout();
    if (r.status >= 500) return; // server trouble; try again later
    if (!r.ok && r.status !== 404) {
      // The server refused it (bad data); tell the user instead of retrying forever.
      const d = await r.json().catch(() => ({}));
      Alert.alert('An entry made offline was not saved', d.error ?? `Error ${r.status}`);
    }
    await editQueue((q) => q.slice(1));
  }
}
// Keep trying in the background while something is waiting.
setInterval(() => { if (waitingCount()) sync(); }, 30_000);

export async function api<T = any>(path: string, method = 'GET', body?: any): Promise<T> {
  if (!recentlyOffline()) await sync(); // anything made offline goes first, so the server sees changes in order
  const entryWrite = method !== 'GET' && /^\/entries(\/-?\d+)?$/.test(path);
  const id = Number(path.split('/')[2] ?? 0);

  // Changing an entry that was itself made offline: rewrite (or drop) its queued upload instead.
  if (entryWrite && id < 0) {
    await editQueue((q) => method === 'DELETE'
      ? q.filter((x) => x.tempId !== id)
      : q.map((x) => (x.tempId === id ? { ...x, body: { ...body, client_id: x.body.client_id } } : x)));
    await applyLocally(method, path, body, id);
    return null as T;
  }
  if (method === 'POST' && path === '/entries') body = { ...body, client_id: clientId() };

  let r: Response;
  try {
    // While older offline changes are still waiting, new ones join the back of the queue (keeps the order).
    if (entryWrite && waitingCount() > 0) throw new Unreachable();
    r = await send(path, method, body);
  } catch {
    if (method === 'GET') {
      const saved = await cached<T>(path);
      if (saved !== undefined) return saved;
      throw new Error('No internet connection');
    }
    if (!entryWrite) throw new Error('No internet connection. This needs to be online.');
    // Offline entry change: show it right away, send it later.
    const tid = method === 'POST' ? tempId() : undefined;
    await editQueue((q) => [...q, { method, path, body, tempId: tid }]);
    setSyncState('pending');
    await applyLocally(method, path, body, tid ?? id);
    return (method === 'POST' ? { id: tid } : null) as T;
  }
  if (r.status === 401) {
    await logout();
    throw new Error('Session expired, please log in again');
  }
  if (r.status === 204) return null as T;
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error ?? `Request failed (${r.status})`);
  if (method === 'GET') remember(path, d);
  return d as T;
}
