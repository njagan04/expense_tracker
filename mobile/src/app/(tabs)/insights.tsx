import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { api, type Entry, type Summary } from '../../lib/api';
import { accountColor, categoryStyle, colors, inr, monthKey, monthLabel, type IconName } from '../../lib/util';
import { Donut, type Slice } from '../../components/Donut';
import { Chips, EntryRow, Group, Money, Screen, s, Segmented, Tile, useFocusData } from '../../components/ui';

type Mode = 'month' | 'year';
type Cat = { label: string; value: number; color: string; icon: IconName; entries: Entry[] };
type Pick = { cat: string } | 'rest' | null;

// Slice colours in fixed order (checked for colour-blind separation on the dark card); the rest fold into grey.
const SLICE_COLORS = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181'];
const REST_COLOR = '#5E5E6E';
const PREVIEW = 6; // entries shown for a picked category before "Show all"

const sumOf = (list: Entry[]) => list.reduce((a, e) => a + e.amount, 0);
const groupBy = (list: Entry[], key: (e: Entry) => string) => {
  const m = new Map<string, Entry[]>();
  for (const e of list) m.set(key(e), [...(m.get(key(e)) ?? []), e]);
  return [...m].map(([label, items]) => ({ label, items, value: sumOf(items) })).sort((a, b) => b.value - a.value);
};

// Income vs spending only: transfers move money between your own accounts, lending is tracked in People.
function summarize(entries: Entry[]) {
  const incomes = entries.filter((e) => e.type === 'income');
  const expenses = entries.filter((e) => e.type === 'expense');
  const income = sumOf(incomes), spent = sumOf(expenses);
  const cats: Cat[] = groupBy(expenses, (e) => e.category ?? (e.person ? 'Sent to people' : 'Uncategorized')).map((g, i) => ({
    label: g.label, value: g.value, entries: g.items,
    color: SLICE_COLORS[i] ?? REST_COLOR,
    icon: g.label === 'Sent to people' ? 'paper-plane' : categoryStyle(g.label).icon,
  }));
  const slices: Slice[] = cats.slice(0, SLICE_COLORS.length).map(({ label, value, color }) => ({ label, value, color }));
  const rest = cats.slice(SLICE_COLORS.length).reduce((a, c) => a + c.value, 0);
  if (rest > 0) slices.push({ label: 'Rest', value: rest, color: REST_COLOR });
  // Where money came from: the person who sent it, else the note (Salary, Rapido…).
  const sources = groupBy(incomes, (e) => e.person ?? e.category ?? e.note ?? 'Other');
  const biggest = [...expenses].sort((a, b) => b.amount - a.amount).slice(0, 3);
  return { income, spent, saved: income - spent, cats, slices, rest, sources, biggest, people: new Set(incomes.filter((e) => e.person).map((e) => e.person)) };
}

export default function Insights() {
  const [mode, setMode] = useState<Mode>('month');
  const [cursor, setCursor] = useState(() => new Date());
  const [account, setAccount] = useState(0); // 0 = all accounts
  const [pick, setPick] = useState<Pick>(null);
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
  const prevDate = new Date(y, cursor.getMonth() - 1, 1);
  const prevKey = mode === 'month' ? monthKey(prevDate) : String(y - 1);
  const prevName = mode === 'month' ? monthLabel(prevDate).split(' ')[0] : String(y - 1);
  const atCurrent = mode === 'month' ? key === monthKey(now) : y === now.getFullYear();
  const inPeriod = (list: Entry[], k: string) => list.filter((e) => e.date.startsWith(k));
  const of = (k: string) => summarize(inPeriod(scoped, k));
  const cur = of(key);
  const prev = of(prevKey);
  const hasPrev = inPeriod(scoped, prevKey).length > 0;

  const reset = () => { setPick(null); setShowAll(false); };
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
  const change = hasPrev && prev.spent > 0 ? Math.round(((cur.spent - prev.spent) / prev.spent) * 100) : null;

  // One selection drives the donut highlight, the list highlight and the entries card.
  const picked = pick && pick !== 'rest' ? cur.cats.find((c) => c.label === pick.cat) ?? null : null;
  const pickedIdx = pick === 'rest' ? cur.slices.length - 1 : picked ? Math.min(cur.cats.indexOf(picked), SLICE_COLORS.length) : null;
  const choose = (p: Pick) => { setPick(p); setShowAll(false); };
  const onSlice = (i: number | null) => choose(i == null ? null : cur.slices[i].label === 'Rest' && i >= SLICE_COLORS.length ? 'rest' : { cat: cur.cats[i].label });
  const center = picked ? { top: picked.label, bottom: inr(picked.value) }
    : pick === 'rest' ? { top: `${cur.cats.length - SLICE_COLORS.length} smaller`, bottom: inr(cur.rest) }
    : { top: 'Total spent', bottom: inr(cur.spent) };

  // Per account: what went out of it and came into it this period, biggest spender first.
  const periodAll = inPeriod(all, key);
  const byAccount = accounts
    .map((a) => {
      const mine = periodAll.filter((e) => e.account_id === a.id);
      return { ...a, spent: sumOf(mine.filter((e) => e.type === 'expense')), received: sumOf(mine.filter((e) => e.type === 'income')) };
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

  const shownEntries = picked ? (showAll ? picked.entries : picked.entries.slice(0, PREVIEW)) : [];

  return (
    <Screen title="Insights" refreshing={refreshing} onRefresh={reload}>
      <View style={{ gap: 14 }}>
        <Segmented<Mode> options={[{ value: 'month', label: 'Monthly' }, { value: 'year', label: 'Yearly' }]} value={mode} onChange={(m) => { setMode(m); setCursor(new Date()); reset(); }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 36 }}>
          <Pressable onPress={() => go(-1)} hitSlop={14}><Ionicons name="chevron-back" size={22} color={colors.accent} /></Pressable>
          <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>{label}</Text>
          <Pressable onPress={() => go(1)} hitSlop={14} disabled={atCurrent}><Ionicons name="chevron-forward" size={22} color={atCurrent ? colors.faint : colors.accent} /></Pressable>
        </View>
        {accounts.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16 }}>
            <Chips<number>
              options={[{ value: 0, label: 'All accounts' }, ...accounts.map((a) => ({ value: a.id, label: a.name }))]}
              value={account}
              onChange={(v) => { setAccount(v); reset(); }}
            />
          </ScrollView>
        )}
      </View>

      {/* The three numbers that matter, centred, with the takeaways underneath. */}
      <View style={[s.card, { paddingVertical: 20 }]}>
        <View style={{ flexDirection: 'row' }}>
          <Figure label="Money in" value={cur.income} color={colors.green} />
          <View style={{ width: 1, backgroundColor: colors.separator }} />
          <Figure label="Spent" value={cur.spent} color={colors.red} />
          <View style={{ width: 1, backgroundColor: colors.separator }} />
          <Figure label={cur.saved >= 0 ? 'Left over' : 'Overspent'} value={Math.abs(cur.saved)} color={cur.saved >= 0 ? colors.text : colors.red} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 18 }}>
          {savedPct !== null && <Pill icon="leaf" text={savedPct >= 0 ? `${savedPct}% saved` : `${-savedPct}% over income`} color={savedPct >= 0 ? colors.green : colors.red} />}
          <Pill icon="calendar-clear" text={`${inr(Math.round(cur.spent / Math.max(days, 1)))} a day`} />
          {change !== null
            ? <Pill icon={change > 0 ? 'trending-up' : 'trending-down'} text={`${Math.abs(change)}% ${change > 0 ? 'more' : 'less'} than ${prevName}`} color={change > 0 ? colors.red : colors.green} />
            : <Pill icon="time" text={`No ${prevName} data to compare`} />}
        </View>
      </View>

      {/* Bank by bank. Tap one to look at just that account. */}
      {!account && byAccount.length > 0 && (
        <Group title="By account">
          {byAccount.map((a, i) => {
            const c = accountColor(a.id);
            return (
              <Pressable key={a.id} onPress={() => { setAccount(a.id); reset(); }} style={({ pressed }) => [s.row, { minHeight: 70 }, pressed && { backgroundColor: colors.pressed }]}>
                <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: c + '26', alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: c, fontWeight: '800', fontSize: 16 }}>{a.name[0]?.toUpperCase()}</Text>
                </View>
                <View style={[s.rowBody, { paddingVertical: 13, gap: 8 }, i < byAccount.length - 1 && s.rowSeparator]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={[s.rowLabel, { flex: 1, fontWeight: '700' }]} numberOfLines={1}>{a.name}</Text>
                    <Money value={a.spent} size={15.5} color={a.spent ? colors.red : colors.muted} />
                  </View>
                  <View style={{ height: 5, borderRadius: 3, backgroundColor: colors.elevated, overflow: 'hidden' }}>
                    <View style={{ width: `${(a.spent / maxSpent) * 100}%`, height: '100%', borderRadius: 3, backgroundColor: c }} />
                  </View>
                  <View style={{ flexDirection: 'row' }}>
                    <Text style={{ flex: 1, color: colors.muted, fontSize: 12 }}>{cur.spent ? `${Math.round((a.spent / cur.spent) * 100)}% of all spending` : 'No spending'}</Text>
                    {a.received > 0 && <Text style={{ color: colors.green, fontSize: 12, fontWeight: '600' }}>Received {inr(a.received)}</Text>}
                  </View>
                </View>
              </Pressable>
            );
          })}
        </Group>
      )}

      {/* Where the money came from. */}
      {cur.sources.length > 0 && (
        <Group title="Money in">
          {cur.sources.map((src, i) => {
            const fromPerson = cur.people.has(src.label);
            const st = fromPerson ? { icon: 'person' as IconName, color: colors.violet } : { icon: 'arrow-down' as IconName, color: colors.green };
            return (
              <View key={src.label} style={[s.row, { minHeight: 56 }]}>
                <Tile icon={st.icon} color={st.color} size={38} />
                <View style={[s.rowBody, i < cur.sources.length - 1 && s.rowSeparator]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.rowLabel, { fontWeight: '600' }]} numberOfLines={1}>{fromPerson ? `From ${src.label}` : src.label}</Text>
                    <Text style={s.rowSub}>{src.items.length === 1 ? '1 entry' : `${src.items.length} entries`}</Text>
                  </View>
                  <Money value={src.value} size={15.5} color={colors.green} />
                </View>
              </View>
            );
          })}
        </Group>
      )}

      {/* Spending by category: tap a slice or a row to see its entries. */}
      <Group title={accountName ? `Spending from ${accountName}` : 'Spending by category'}>
        {!cur.cats.length ? (
          <Text style={{ color: colors.muted, padding: 24, textAlign: 'center' }}>No spending in {label}{accountName ? ` from ${accountName}` : ''}.</Text>
        ) : (
          <View style={{ paddingTop: 22 }}>
            <Donut slices={cur.slices} selected={pickedIdx} center={center} onSelect={onSlice} />
            <View style={{ marginTop: 18 }}>
              {cur.cats.map((c, i) => {
                const on = picked === c || (pick === 'rest' && i >= SLICE_COLORS.length);
                return (
                  <Pressable key={c.label} onPress={() => choose(picked === c ? null : { cat: c.label })} style={({ pressed }) => [s.row, { minHeight: 56 }, (on || pressed) && { backgroundColor: colors.pressed }]}>
                    <Tile icon={c.icon} color={c.color} size={38} />
                    <View style={[s.rowBody, i < cur.cats.length - 1 && s.rowSeparator]}>
                      <View style={{ flex: 1 }}>
                        <Text style={[s.rowLabel, { fontWeight: on ? '700' : '600' }]} numberOfLines={1}>{c.label}</Text>
                        <Text style={s.rowSub}>{c.entries.length === 1 ? '1 entry' : `${c.entries.length} entries`} · {Math.round((c.value / cur.spent) * 100)}%</Text>
                      </View>
                      <Money value={c.value} size={15.5} />
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}
      </Group>

      {/* Entries of the picked category, in their own card. */}
      {picked && (
        <Group title={`${picked.label} · ${picked.entries.length === 1 ? '1 entry' : `${picked.entries.length} entries`}`}>
          {shownEntries.map((e, i) => <EntryRow key={e.id} e={e} showDate last={i === shownEntries.length - 1 && picked.entries.length <= PREVIEW} />)}
          {picked.entries.length > PREVIEW && (
            <Pressable onPress={() => setShowAll((v) => !v)} style={({ pressed }) => [{ paddingVertical: 14, alignItems: 'center' }, pressed && { opacity: 0.6 }]}>
              <Text style={{ color: colors.accent, fontWeight: '700' }}>{showAll ? 'Show less' : `Show all ${picked.entries.length}`}</Text>
            </Pressable>
          )}
        </Group>
      )}

      {mode === 'year' && (
        <Group title="Month by month">
          <View style={[s.row, { minHeight: 36 }]}>
            <View style={[s.rowBody, s.rowSeparator, { paddingVertical: 9 }]}>
              {['Month', 'In', 'Spent', 'Left'].map((h, i) => (
                <Text key={h} style={{ flex: i === 0 ? 0.7 : 1, textAlign: i === 0 ? 'left' : 'right', color: colors.muted, fontSize: 12, fontWeight: '700' }}>{h}</Text>
              ))}
            </View>
          </View>
          {yearRows.map((r, i) => (
            <Pressable key={r.k} onPress={() => { setMode('month'); setCursor(new Date(r.k + '-01T00:00:00')); reset(); }} style={({ pressed }) => [s.row, { minHeight: 46 }, pressed && { backgroundColor: colors.pressed }]}>
              <View style={[s.rowBody, i < yearRows.length - 1 && s.rowSeparator]}>
                <Text style={{ flex: 0.7, color: colors.text, fontWeight: '600' }}>{monthLabel(new Date(r.k + '-01T00:00:00')).slice(0, 3)}</Text>
                <Num v={r.income} color={r.income ? colors.green : colors.muted} />
                <Num v={r.spent} color={r.spent ? colors.red : colors.muted} />
                <Num v={r.saved} color={r.saved < 0 ? colors.red : r.saved > 0 ? colors.text : colors.muted} />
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

function Figure({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 6, paddingHorizontal: 4 }}>
      <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: '700', letterSpacing: 0.6 }}>{label.toUpperCase()}</Text>
      <Money value={value} size={18} color={color} />
    </View>
  );
}

function Pill({ icon, text, color = colors.muted }: { icon: IconName; text: string; color?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 14, backgroundColor: colors.elevated }}>
      <Ionicons name={icon} size={13} color={color} />
      <Text style={{ color: colors.text, fontSize: 12.5, fontWeight: '600' }}>{text}</Text>
    </View>
  );
}

function Num({ v, color = colors.text }: { v: number; color?: string }) {
  return <Text style={{ flex: 1, textAlign: 'right', color, fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit>{v ? inr(Math.round(Math.abs(v))).replace('₹', '') : '—'}</Text>;
}
