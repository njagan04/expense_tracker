import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { api, type Entry, type Summary } from '../../lib/api';
import { accountColor, categoryStyle, colors, inr, monthKey, monthLabel, topCategory, type IconName } from '../../lib/util';
import { Donut, type Slice } from '../../components/Donut';
import { Chips, EntryRow, Group, Money, Screen, s, Segmented, Tile, useFocusData } from '../../components/ui';

type Mode = 'month' | 'year';
type Kind = 'expense' | 'income';
// color = its donut slice (grey once folded into "Rest"); tint = the category's own colour for its icon.
type Cat = { label: string; value: number; color: string; icon: IconName; tint: string; entries: Entry[] };

// Slice colours in fixed order (checked for colour-blind separation on the dark card); the rest fold into grey.
const SLICE_COLORS = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181'];
const REST_COLOR = '#5E5E6E';
const PREVIEW = 6; // entries shown when a category opens, before "Show all"

const sumOf = (list: Entry[]) => list.reduce((a, e) => a + e.amount, 0);

// Groups entries (biggest first) into donut-ready categories.
function breakdown(list: Entry[], key: (e: Entry) => string, style: (label: string, e: Entry) => { icon: IconName; color: string }) {
  const m = new Map<string, Entry[]>();
  for (const e of list) m.set(key(e), [...(m.get(key(e)) ?? []), e]);
  const cats: Cat[] = [...m]
    .map(([label, entries]) => ({ label, entries, value: sumOf(entries) }))
    .sort((a, b) => b.value - a.value)
    .map((c, i) => {
      const st = style(c.label, c.entries[0]);
      return { ...c, color: SLICE_COLORS[i] ?? REST_COLOR, icon: st.icon, tint: st.color };
    });
  const slices: Slice[] = cats.slice(0, SLICE_COLORS.length).map(({ label, value, color }) => ({ label, value, color }));
  const rest = cats.slice(SLICE_COLORS.length).reduce((a, c) => a + c.value, 0);
  if (rest > 0) slices.push({ label: 'Rest', value: rest, color: REST_COLOR });
  return { cats, slices, rest, total: sumOf(list) };
}

// Income vs spending only: transfers move money between your own accounts, lending is tracked in People.
function summarize(entries: Entry[]) {
  const incomes = entries.filter((e) => e.type === 'income');
  const expenses = entries.filter((e) => e.type === 'expense');
  const income = sumOf(incomes), spent = sumOf(expenses);
  return {
    income, spent, saved: income - spent,
    expense: breakdown(expenses, (e) => topCategory(e) ?? (e.person ? 'Sent to people' : 'Uncategorized'),
      (l) => (l === 'Sent to people' ? { icon: 'paper-plane', color: colors.violet } : categoryStyle(l))),
    // Where money came from: its income category, with money from people grouped together (opens per person).
    income_: breakdown(incomes, (e) => topCategory(e) ?? (e.person ? 'From people' : 'Uncategorized'),
      (l) => (l === 'From people' ? { icon: 'people', color: colors.violet }
        : /^(other|uncategorized)$/i.test(l) ? { icon: 'arrow-down', color: colors.green } : categoryStyle(l))),
    biggest: [...expenses].sort((a, b) => b.amount - a.amount).slice(0, 3),
  };
}

export default function Insights() {
  const [mode, setMode] = useState<Mode>('month');
  const [cursor, setCursor] = useState(() => new Date());
  const [account, setAccount] = useState(0); // 0 = all accounts
  const [kind, setKind] = useState<Kind>('expense');
  const [open, setOpen] = useState<string | null>(null); // opened category ('Rest' = the grey slice)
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
  const view = kind === 'expense' ? cur.expense : cur.income_;

  const choose = (label: string | null) => setOpen(label);
  const reset = () => choose(null);
  const go = (n: number) => {
    reset();
    setCursor((d) => (mode === 'month' ? new Date(d.getFullYear(), d.getMonth() + n, 1) : new Date(d.getFullYear() + n, 0, 1)));
  };
  const label = mode === 'month' ? monthLabel(cursor) : String(y);
  const accountName = accounts.find((a) => a.id === account)?.name;

  const days = mode === 'month'
    ? (atCurrent ? now.getDate() : new Date(y, cursor.getMonth() + 1, 0).getDate())
    : (atCurrent ? Math.ceil((now.getTime() - new Date(y, 0, 1).getTime()) / 86_400_000) : 365);
  const savedPct = cur.income > 0 ? Math.round(((cur.income - cur.spent) / cur.income) * 100) : null;
  const change = hasPrev && prev.spent > 0 ? Math.round(((cur.spent - prev.spent) / prev.spent) * 100) : null;

  // The donut and the list share one selection: tapping either opens that category's entries in place.
  const openIdx = open == null ? -1 : view.cats.findIndex((c) => c.label === open);
  const restOpen = open === 'Rest' && openIdx < 0;
  const pickedSlice = restOpen ? view.slices.length - 1 : openIdx < 0 ? null : Math.min(openIdx, SLICE_COLORS.length);
  const onSlice = (i: number | null) => choose(i == null ? null : i >= SLICE_COLORS.length ? 'Rest' : view.cats[i].label);
  const opened = openIdx >= 0 ? view.cats[openIdx] : null;
  const center = opened ? { top: opened.label, bottom: inr(opened.value) }
    : restOpen ? { top: `${view.cats.length - SLICE_COLORS.length} smaller`, bottom: inr(view.rest) }
    : { top: kind === 'expense' ? 'Total spent' : 'Total received', bottom: inr(view.total) };

  // Per account: money that came in and went out this period.
  const periodAll = inPeriod(all, key);
  const byAccount = accounts
    .map((a) => {
      const mine = periodAll.filter((e) => e.account_id === a.id);
      return { ...a, spent: sumOf(mine.filter((e) => e.type === 'expense')), received: sumOf(mine.filter((e) => e.type === 'income')) };
    })
    .filter((a) => a.spent || a.received)
    .sort((a, b) => b.spent + b.received - (a.spent + a.received));

  // Year view: one row per month, newest first (up to this month for the current year).
  const yearRows = mode === 'year'
    ? Array.from({ length: (atCurrent ? now.getMonth() : 11) + 1 }, (_, m) => {
        const k = `${y}-${String(m + 1).padStart(2, '0')}`;
        return { k, ...of(k) };
      }).reverse()
    : [];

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

      {/* Bank by bank: money in (green) and spent (red). Tap one to look at just that account. */}
      {!account && byAccount.length > 0 && (
        <Group title="By account">
          <View style={[s.row, { minHeight: 32 }]}>
            <View style={[s.rowBody, s.rowSeparator, { paddingVertical: 8 }]}>
              <Text style={{ flex: 1, color: colors.muted, fontSize: 12, fontWeight: '700' }}>Account</Text>
              <Text style={{ width: 92, textAlign: 'right', color: colors.muted, fontSize: 12, fontWeight: '700' }}>In</Text>
              <Text style={{ width: 92, textAlign: 'right', color: colors.muted, fontSize: 12, fontWeight: '700' }}>Spent</Text>
            </View>
          </View>
          {byAccount.map((a, i) => {
            const c = accountColor(a.id);
            return (
              <Pressable key={a.id} onPress={() => { setAccount(a.id); reset(); }} style={({ pressed }) => [s.row, { minHeight: 56 }, pressed && { backgroundColor: colors.pressed }]}>
                <View style={[s.rowBody, i < byAccount.length - 1 && s.rowSeparator]}>
                  <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: c + '26', alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ color: c, fontWeight: '800', fontSize: 14 }}>{a.name[0]?.toUpperCase()}</Text>
                    </View>
                    <Text style={[s.rowLabel, { flex: 1, fontWeight: '700' }]} numberOfLines={1}>{a.name}</Text>
                  </View>
                  <View style={{ width: 92, alignItems: 'flex-end' }}>{a.received ? <Money value={a.received} size={14.5} color={colors.green} /> : <Dash />}</View>
                  <View style={{ width: 92, alignItems: 'flex-end' }}>{a.spent ? <Money value={a.spent} size={14.5} color={colors.red} /> : <Dash />}</View>
                </View>
              </Pressable>
            );
          })}
        </Group>
      )}

      {/* Expense or income by category; tap a slice or a row to open its entries right there. */}
      <Group title={accountName ? `${accountName} by category` : 'By category'}>
        <View style={{ padding: 12, paddingBottom: 0 }}>
          <Segmented<Kind> options={[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }]} value={kind} onChange={(k) => { setKind(k); reset(); }} />
        </View>
        {!view.cats.length ? (
          <Text style={{ color: colors.muted, padding: 28, textAlign: 'center' }}>
            No {kind === 'expense' ? 'spending' : 'income'} in {label}{accountName ? ` for ${accountName}` : ''}.
          </Text>
        ) : (
          <View style={{ paddingTop: 20 }}>
            <Donut slices={view.slices} selected={pickedSlice} center={center} onSelect={onSlice} />
            <View style={{ marginTop: 18 }}>
              {view.cats.map((c, i) => {
                const on = opened === c;
                const lit = on || (restOpen && i >= SLICE_COLORS.length);
                return (
                  <View key={c.label}>
                    <Pressable onPress={() => choose(on ? null : c.label)} style={({ pressed }) => [s.row, { minHeight: 56 }, (lit || pressed) && { backgroundColor: colors.pressed }]}>
                      <Tile icon={c.icon} color={c.tint} size={38} />
                      <View style={[s.rowBody, !on && i < view.cats.length - 1 && s.rowSeparator]}>
                        <View style={{ flex: 1 }}>
                          <Text style={[s.rowLabel, { fontWeight: on ? '700' : '600' }]} numberOfLines={1}>{c.label}</Text>
                          {/* The small square is this category's colour in the donut. */}
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 }}>
                            <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: c.color }} />
                            <Text style={[s.rowSub, { marginTop: 0 }]}>{Math.round((c.value / view.total) * 100)}%</Text>
                          </View>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Money value={c.value} size={15.5} color={kind === 'income' ? colors.green : colors.red} />
                          <Text style={s.rowSub}>{c.entries.length === 1 ? '1 entry' : `${c.entries.length} entries`}</Text>
                        </View>
                        <Ionicons name={on ? 'chevron-up' : 'chevron-down'} size={16} color={colors.muted} />
                      </View>
                    </Pressable>
                    {on && (
                      <View style={[{ paddingBottom: 6 }, i < view.cats.length - 1 && s.rowSeparator]}>
                        <CategoryDetail key={c.label} c={c} income={kind === 'income'} />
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

// Inside an opened category. With subcategories: one row per subcategory (amount, share bar, count),
// each opening its own entries. Without: the entries straight away.
function CategoryDetail({ c, income }: { c: Cat; income: boolean }) {
  const [openSub, setOpenSub] = useState<string | null>(null);
  if (!c.entries.some((e) => e.parent_category)) return <Entries list={c.entries} color={c.tint} indent={14} />;

  const m = new Map<string, Entry[]>();
  for (const e of c.entries) {
    const k = e.parent_category ? e.category! : `${c.label} (no subcategory)`;
    m.set(k, [...(m.get(k) ?? []), e]);
  }
  const subs = [...m].map(([name, list]) => ({ name, list, value: sumOf(list) })).sort((a, b) => b.value - a.value);
  return (
    <View>
      {subs.map((x) => {
        const on = openSub === x.name;
        return (
          <View key={x.name}>
            <Pressable onPress={() => setOpenSub(on ? null : x.name)} style={({ pressed }) => [{ paddingLeft: 64, paddingRight: 16, paddingVertical: 10, gap: 6 }, (on || pressed) && { backgroundColor: colors.pressed }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontSize: 14.5, fontWeight: on ? '700' : '600' }} numberOfLines={1}>{x.name}</Text>
                  <Text style={{ color: colors.muted, fontSize: 12, marginTop: 1 }}>{x.list.length === 1 ? '1 entry' : `${x.list.length} entries`}</Text>
                </View>
                <Money value={x.value} size={14.5} color={income ? colors.green : colors.red} />
                <Ionicons name={on ? 'chevron-up' : 'chevron-down'} size={15} color={colors.muted} />
              </View>
              <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.elevated, overflow: 'hidden' }}>
                <View style={{ width: `${(x.value / c.value) * 100}%`, height: '100%', borderRadius: 2, backgroundColor: c.tint }} />
              </View>
            </Pressable>
            {on && <Entries list={x.list} color={c.tint} indent={45} />}
          </View>
        );
      })}
    </View>
  );
}

// A list of entries on a timeline, first few then "Show all".
function Entries({ list, color, indent }: { list: Entry[]; color: string; indent: number }) {
  const [all, setAll] = useState(false);
  const shown = all ? list : list.slice(0, PREVIEW);
  return (
    <View>
      {shown.map((e, j) => <MiniEntry key={e.id} e={e} color={color} first={j === 0} last={j === shown.length - 1} indent={indent} />)}
      {list.length > PREVIEW && (
        <Pressable onPress={() => setAll((v) => !v)} style={({ pressed }) => [{ paddingVertical: 10, paddingLeft: indent + 50 }, pressed && { opacity: 0.6 }]}>
          <Text style={{ color: colors.accent, fontWeight: '700' }}>{all ? 'Show less' : `Show all ${list.length}`}</Text>
        </Pressable>
      )}
    </View>
  );
}

// One entry on the timeline (the dot sits under the category or subcategory it belongs to). Tap to edit it.
function MiniEntry({ e, color, first, last, indent }: { e: Entry; color: string; first: boolean; last: boolean; indent: number }) {
  // Money to/from a person is titled by the person; otherwise the note says what it was.
  const title = e.person ? (e.type === 'income' ? `From ${e.person}` : `Sent to ${e.person}`) : e.note ?? e.category ?? 'No note';
  const when = [`${Number(e.date.slice(8))} ${monthLabel(new Date(`${e.date.slice(0, 7)}-01T00:00:00`)).slice(0, 3)}`, e.account, e.person && e.note].filter(Boolean).join(' · ');
  const line = (show: boolean) => <View style={{ flex: 1, width: 2, backgroundColor: show ? color + '40' : 'transparent' }} />;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/entry', params: { entry: JSON.stringify(e) } })}
      style={({ pressed }) => [{ flexDirection: 'row', paddingLeft: indent, paddingRight: 40 }, pressed && { backgroundColor: colors.pressed }]}
    >
      <View style={{ width: 38, alignItems: 'center' }}>
        {line(!first)}
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
        {line(!last)}
      </View>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, marginLeft: 12, paddingVertical: 9 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 14.5, fontWeight: '500' }} numberOfLines={1}>{title}</Text>
          <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }} numberOfLines={1}>{when}</Text>
        </View>
        <Money value={e.amount} size={14} color={e.type === 'income' ? colors.green : colors.muted} />
      </View>
    </Pressable>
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

const Dash = () => <Text style={{ color: colors.faint, fontSize: 14 }}>—</Text>;

function Num({ v, color = colors.text }: { v: number; color?: string }) {
  return <Text style={{ flex: 1, textAlign: 'right', color, fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit>{v ? inr(Math.round(Math.abs(v))).replace('₹', '') : '—'}</Text>;
}
