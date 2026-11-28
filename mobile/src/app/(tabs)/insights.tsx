import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { api, type Entry, type Summary } from '../../lib/api';
import { accountColor, colors, inr, monthKey, monthLabel } from '../../lib/util';
import { Donut, type Slice } from '../../components/Donut';
import { Chips, EntryRow, Group, Screen, s, Segmented, useFocusData } from '../../components/ui';

type Mode = 'month' | 'year';
type Cat = { label: string; value: number; color: string; entries: Entry[] };

// Slice colours in fixed order (checked for colour-blind separation on the dark card); the rest fold into grey.
const SLICE_COLORS = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181'];
const REST_COLOR = '#5E5E6E';
const PREVIEW = 8; // entries shown when a category opens, before "Show all"

// Income vs spending only: transfers move money between your own accounts, lending is tracked in People.
function summarize(entries: Entry[]) {
  const income = entries.filter((e) => e.type === 'income').reduce((a, e) => a + e.amount, 0);
  const expenses = entries.filter((e) => e.type === 'expense');
  const spent = expenses.reduce((a, e) => a + e.amount, 0);
  const byCat = new Map<string, Entry[]>();
  for (const e of expenses) {
    const k = e.category ?? (e.person ? 'Sent to people' : 'Uncategorized');
    byCat.set(k, [...(byCat.get(k) ?? []), e]);
  }
  const cats: Cat[] = [...byCat]
    .map(([label, list]) => ({ label, entries: list, value: list.reduce((a, e) => a + e.amount, 0) }))
    .sort((a, b) => b.value - a.value)
    .map((c, i) => ({ ...c, color: SLICE_COLORS[i] ?? REST_COLOR }));
  const slices: Slice[] = cats.slice(0, SLICE_COLORS.length).map(({ label, value, color }) => ({ label, value, color }));
  const rest = cats.slice(SLICE_COLORS.length).reduce((a, c) => a + c.value, 0);
  if (rest > 0) slices.push({ label: `Rest (${cats.length - SLICE_COLORS.length})`, value: rest, color: REST_COLOR });
  const biggest = [...expenses].sort((a, b) => b.amount - a.amount).slice(0, 3);
  return { income, spent, saved: income - spent, cats, slices, biggest };
}

export default function Insights() {
  const [mode, setMode] = useState<Mode>('month');
  const [cursor, setCursor] = useState(() => new Date());
  const [account, setAccount] = useState<number>(0); // 0 = all accounts
  const [open, setOpen] = useState<string | null>(null); // expanded category
  const [showAll, setShowAll] = useState(false);
  // ponytail: loads every entry and totals on the phone; fine for a personal tracker, move to SQL if it reaches many thousands.
  const { data, refreshing, reload } = useFocusData(() =>
    Promise.all([api<{ entries: Entry[] }>('/entries'), api<Summary>('/summary')]).then(([r, sm]) => ({ entries: r.entries, accounts: sm.accounts })),
  );
  const accounts = data?.accounts ?? [];
  const all = data?.entries ?? [];
  // The account filter applies to the whole page: money in and out of that one account.
  const scoped = account ? all.filter((e) => e.account_id === account) : all;

  const now = new Date();
  const y = cursor.getFullYear();
  const key = mode === 'month' ? monthKey(cursor) : String(y);
  const prevKey = mode === 'month' ? monthKey(new Date(y, cursor.getMonth() - 1, 1)) : String(y - 1);
  const prevName = mode === 'month' ? monthLabel(new Date(y, cursor.getMonth() - 1, 1)).split(' ')[0] : String(y - 1);
  const atCurrent = mode === 'month' ? key === monthKey(now) : y === now.getFullYear();
  const inPeriod = (list: Entry[], k: string) => list.filter((e) => e.date.startsWith(k));
  const of = (k: string) => summarize(inPeriod(scoped, k));
  const cur = of(key);
  const prev = of(prevKey);

  const reset = () => { setOpen(null); setShowAll(false); };
  const go = (n: number) => {
    reset();
    setCursor((d) => (mode === 'month' ? new Date(d.getFullYear(), d.getMonth() + n, 1) : new Date(d.getFullYear() + n, 0, 1)));
  };
  const label = mode === 'month' ? monthLabel(cursor) : String(y);
  const accountName = accounts.find((a) => a.id === account)?.name;

  const days = mode === 'month'
    ? (atCurrent ? now.getDate() : new Date(y, cursor.getMonth() + 1, 0).getDate())
    : (atCurrent ? Math.ceil((now.getTime() - new Date(y, 0, 1).getTime()) / 86_400_000) : 365);
  const savedPct = cur.income > 0 ? Math.round((cur.saved / cur.income) * 100) : null;
  const spentChange = prev.spent > 0 ? Math.round(((cur.spent - prev.spent) / prev.spent) * 100) : null;

  // Donut highlight follows the open category (categories past the top five light up "Rest").
  const openIdx = open == null ? -1 : cur.cats.findIndex((c) => c.label === open);
  const picked = openIdx < 0 ? null : Math.min(openIdx, cur.slices.length - 1);
  const sel = picked != null ? cur.slices[picked] : null;

  // Per account: what went out of it and came into it this period, biggest spender first.
  const periodAll = inPeriod(all, key);
  const byAccount = accounts
    .map((a) => {
      const mine = periodAll.filter((e) => e.account_id === a.id);
      const sum = (t: Entry['type']) => mine.filter((e) => e.type === t).reduce((x, e) => x + e.amount, 0);
      return { ...a, spent: sum('expense'), received: sum('income') };
    })
    .filter((a) => a.spent || a.received)
    .sort((a, b) => b.spent - a.spent);
  const maxSpent = Math.max(...byAccount.map((a) => a.spent), 1);

  // Year view: one row per month, newest first (up to this month for the current year).
  const yearRows = mode === 'year'
    ? Array.from({ length: (atCurrent ? now.getMonth() : 11) + 1 }, (_, m) => {
        const k = `${y}-${String(m + 1).padStart(2, '0')}`;
        return { k, ...of(k) };
      }).reverse()
    : [];

  return (
    <Screen title="Insights" refreshing={refreshing} onRefresh={reload}>
      <View style={{ gap: 16 }}>
        <Segmented<Mode> options={[{ value: 'month', label: 'Monthly' }, { value: 'year', label: 'Yearly' }]} value={mode} onChange={(m) => { setMode(m); setCursor(new Date()); reset(); }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 36 }}>
          <Pressable onPress={() => go(-1)} hitSlop={14}><Ionicons name="chevron-back" size={22} color={colors.accent} /></Pressable>
          <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>{label}</Text>
          <Pressable onPress={() => go(1)} hitSlop={14} disabled={atCurrent}><Ionicons name="chevron-forward" size={22} color={atCurrent ? colors.faint : colors.accent} /></Pressable>
        </View>
        {accounts.length > 1 && (
          <Chips<number>
            options={[{ value: 0, label: 'All accounts' }, ...accounts.map((a) => ({ value: a.id, label: a.name }))]}
            value={account}
            onChange={(v) => { setAccount(v); reset(); }}
          />
        )}
      </View>

      {/* Summary: income, spent, saved in one card. */}
      <View style={s.card}>
        <View style={{ flexDirection: 'row' }}>
          <Figure label={account ? 'Money in' : 'Income'} value={inr(cur.income)} color={colors.green} />
          <Figure label="Spent" value={inr(cur.spent)} />
          <Figure label={cur.saved >= 0 ? (account ? 'Left over' : 'Saved') : 'Overspent'} value={inr(Math.abs(cur.saved))} color={cur.saved >= 0 ? colors.accent : colors.red} />
        </View>
        <View style={{ height: 1, backgroundColor: colors.separator, marginVertical: 14 }} />
        <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 20 }}>
          {savedPct !== null && <Text style={{ color: colors.text, fontWeight: '700' }}>{savedPct >= 0 ? `${savedPct}% saved` : `${-savedPct}% over income`}</Text>}
          {savedPct !== null && '  ·  '}
          Avg <Text style={{ color: colors.text, fontWeight: '700' }}>{inr(Math.round(cur.spent / Math.max(days, 1)))}</Text>/day
          {spentChange !== null && '  ·  '}
          {spentChange !== null && (
            <Text style={{ color: spentChange > 0 ? colors.red : colors.green, fontWeight: '700' }}>
              {spentChange > 0 ? '▲' : '▼'} {Math.abs(spentChange)}% spend vs {prevName}
            </Text>
          )}
        </Text>
      </View>

      {/* Bank by bank: where the money went out from. Tap one to look at just that account. */}
      {!account && byAccount.length > 0 && (
        <Group title="By account" footer="Tap an account to see only its spending.">
          {byAccount.map((a, i) => {
            const c = accountColor(a.id);
            return (
              <Pressable key={a.id} onPress={() => { setAccount(a.id); reset(); }} style={({ pressed }) => [s.row, { minHeight: 64 }, pressed && { backgroundColor: colors.pressed }]}>
                <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: c + '26', alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: c, fontWeight: '800', fontSize: 15 }}>{a.name[0]?.toUpperCase()}</Text>
                </View>
                <View style={[s.rowBody, { paddingVertical: 12, gap: 7 }, i < byAccount.length - 1 && s.rowSeparator]}>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
                    <Text style={[s.rowLabel, { flex: 1, fontWeight: '600' }]} numberOfLines={1}>{a.name}</Text>
                    <Text style={[s.amount, { fontSize: 15, color: a.spent ? colors.red : colors.muted }]}>{inr(a.spent)}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <View style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: colors.elevated, overflow: 'hidden' }}>
                      <View style={{ width: `${(a.spent / maxSpent) * 100}%`, height: '100%', borderRadius: 3, backgroundColor: c }} />
                    </View>
                    <Text style={{ color: colors.muted, fontSize: 12 }}>
                      {cur.spent ? `${Math.round((a.spent / cur.spent) * 100)}%` : ''}{a.received ? `  ·  in ${inr(a.received)}` : ''}
                    </Text>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </Group>
      )}

      {/* Spending by category: tap a category to open its entries. */}
      <Group title={accountName ? `Spending from ${accountName}` : 'Spending by category'} footer={cur.cats.length ? 'Tap a category to see its entries.' : undefined}>
        {!cur.cats.length ? (
          <Text style={{ color: colors.muted, padding: 24, textAlign: 'center' }}>No spending in {label}{accountName ? ` from ${accountName}` : ''}.</Text>
        ) : (
          <View style={{ paddingTop: 20, gap: 18 }}>
            <Donut
              slices={cur.slices}
              selected={picked}
              center={sel && open ? { top: open, bottom: inr(cur.cats[openIdx].value) } : { top: 'Total spent', bottom: inr(cur.spent) }}
            />
            <View>
              {cur.cats.map((c, i) => {
                const on = open === c.label;
                const list = on ? (showAll ? c.entries : c.entries.slice(0, PREVIEW)) : [];
                return (
                  <View key={c.label}>
                    <Pressable onPress={() => { setOpen(on ? null : c.label); setShowAll(false); }} style={({ pressed }) => [s.row, { minHeight: 50 }, (on || pressed) && { backgroundColor: colors.pressed }]}>
                      <View style={{ width: 12, height: 12, borderRadius: 4, backgroundColor: c.color }} />
                      <View style={[s.rowBody, (on || i < cur.cats.length - 1) && s.rowSeparator]}>
                        <View style={{ flex: 1 }}>
                          <Text style={[s.rowLabel, { fontWeight: on ? '700' : '500' }]} numberOfLines={1}>{c.label}</Text>
                          <Text style={{ color: colors.muted, fontSize: 12 }}>{c.entries.length} {c.entries.length === 1 ? 'entry' : 'entries'}</Text>
                        </View>
                        <Text style={[s.amount, { fontSize: 15 }]}>{inr(c.value)}</Text>
                        <Text style={{ color: colors.muted, fontSize: 13, width: 40, textAlign: 'right' }}>{Math.round((c.value / cur.spent) * 100)}%</Text>
                        <Ionicons name={on ? 'chevron-up' : 'chevron-down'} size={16} color={colors.muted} />
                      </View>
                    </Pressable>
                    {on && (
                      <View style={{ backgroundColor: 'rgba(255,255,255,0.025)' }}>
                        {list.map((e, j) => <EntryRow key={e.id} e={e} last={j === list.length - 1 && c.entries.length <= PREVIEW} showDate />)}
                        {c.entries.length > PREVIEW && (
                          <Pressable onPress={() => setShowAll((v) => !v)} style={({ pressed }) => [{ paddingVertical: 13, alignItems: 'center' }, pressed && { opacity: 0.6 }]}>
                            <Text style={{ color: colors.accent, fontWeight: '600' }}>{showAll ? 'Show less' : `Show all ${c.entries.length}`}</Text>
                          </Pressable>
                        )}
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          </View>
        )}
      </Group>

      {mode === 'year' && (
        <Group title="Month by month" footer="Tap a month to open it.">
          <View style={[s.row, { minHeight: 36 }]}>
            <View style={[s.rowBody, s.rowSeparator, { paddingVertical: 9 }]}>
              {['Month', account ? 'In' : 'Income', 'Spent', account ? 'Left' : 'Saved'].map((h, i) => (
                <Text key={h} style={{ flex: i === 0 ? 0.7 : 1, textAlign: i === 0 ? 'left' : 'right', color: colors.muted, fontSize: 12, fontWeight: '700' }}>{h}</Text>
              ))}
            </View>
          </View>
          {yearRows.map((r, i) => (
            <Pressable key={r.k} onPress={() => { setMode('month'); setCursor(new Date(r.k + '-01T00:00:00')); reset(); }} style={({ pressed }) => [s.row, { minHeight: 46 }, pressed && { backgroundColor: colors.pressed }]}>
              <View style={[s.rowBody, i < yearRows.length - 1 && s.rowSeparator]}>
                <Text style={{ flex: 0.7, color: colors.text, fontWeight: '600' }}>{monthLabel(new Date(r.k + '-01T00:00:00')).slice(0, 3)}</Text>
                <Num v={r.income} />
                <Num v={r.spent} />
                <Num v={r.saved} color={r.saved < 0 ? colors.red : r.saved > 0 ? colors.green : colors.muted} />
              </View>
            </Pressable>
          ))}
        </Group>
      )}

      {mode === 'month' && cur.biggest.length > 0 && (
        <Group title="Biggest expenses">
          {cur.biggest.map((e, i) => <EntryRow key={e.id} e={e} last={i === cur.biggest.length - 1} showDate />)}
        </Group>
      )}
    </Screen>
  );
}

function Figure({ label, value, color = colors.text }: { label: string; value: string; color?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: '600' }}>{label}</Text>
      <Text style={{ color, fontSize: 17, fontWeight: '800', marginTop: 4, fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    </View>
  );
}

function Num({ v, color = colors.text }: { v: number; color?: string }) {
  return <Text style={{ flex: 1, textAlign: 'right', color, fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit>{v ? inr(Math.round(v)).replace('₹', '') : '—'}</Text>;
}
