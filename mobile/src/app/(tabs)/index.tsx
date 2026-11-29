import { useEffect, useRef, useState } from 'react';
import { Animated, AppState, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle } from 'react-native-svg';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { api, getSyncState, onSyncState, sync, userName, type Entry, type EntryType, type Summary, type SyncState } from '../../lib/api';
import { accountColor, colors, greeting, heroGradient, monthKey, monthLabel, TYPE_STYLE, type IconName } from '../../lib/util';
import { Avatar } from '../../components/PersonPicker';
import { Dot, useAnnouncement } from '../../components/Announcement';
import { CountUp, Empty, EntryRow, Group, HiddenAmount, IconButton, Money, Row, Screen, s, Tap, TextAction, useFocusData } from '../../components/ui';

const QUICK: { type: EntryType; label: string; icon: IconName }[] = [
  { type: 'expense', label: 'Spend', icon: 'arrow-up' },
  { type: 'income', label: 'Receive', icon: 'arrow-down' },
  { type: 'transfer', label: 'Transfer', icon: 'swap-horizontal' },
  { type: 'lend', label: 'Lend', icon: 'person-add' },
  { type: 'repay', label: 'Got back', icon: 'checkmark-done' },
];


export default function Home() {
  const { data, refreshing, reload } = useFocusData(async () => {
    const [summary, { entries }] = await Promise.all([
      api<Summary>('/summary'),
      api<{ entries: Entry[] }>(`/entries?month=${monthKey(new Date())}`),
    ]);
    return { summary, entries };
  });

  // Balances start hidden, like a bank app, and hide again whenever the app goes to the background.
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st === 'background') setHidden(true); });
    return () => sub.remove();
  }, []);
  const toggleHidden = () => setHidden((h) => !h);


  const announcement = useAnnouncement(); // red dot on Settings while there's an unread message
  const accounts = data?.summary.accounts ?? [];
  const entries = data?.entries ?? [];
  const total = accounts.reduce((t, a) => t + a.balance, 0);
  const sum = (type: Entry['type']) => entries.filter((e) => e.type === type).reduce((t, e) => t + e.amount, 0);
  const owing = (data?.summary.people ?? []).filter((p) => p.owes > 0).sort((a, b) => b.owes - a.owes);
  const owed = owing.reduce((t, p) => t + p.owes, 0);
  const recent = entries.slice(0, 6);
  const month = monthLabel(new Date()).split(' ')[0];

  return (
    <Screen
      title={userName()}
      eyebrow={greeting()}
      cranes
      refreshing={refreshing}
      onRefresh={reload}
      left={
        <LinearGradient colors={heroGradient} style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontSize: 19, fontWeight: '800' }}>{userName()[0]?.toUpperCase()}</Text>
        </LinearGradient>
      }
      right={
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <SyncButton onDone={reload} />
          <View>
            <IconButton icon="settings-outline" onPress={() => router.push('/settings')} />
            {announcement.unread && <Dot />}
          </View>
        </View>
      }
    >
      {/* Balance card, styled like a physical bank card. */}
      <View style={{ borderRadius: 28, overflow: 'hidden' }}>
        <LinearGradient colors={heroGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: 22 }}>
          {/* Faint rings in the corner, like the print on a card. */}
          <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
            {[70, 120, 170, 220].map((r) => <Circle key={r} cx="92%" cy="6%" r={r} stroke="#fff" strokeOpacity={0.09} strokeWidth={1.5} fill="none" />)}
          </Svg>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ color: 'rgba(255,255,255,0.72)', fontSize: 12, fontWeight: '700', letterSpacing: 1.4 }}>TOTAL BALANCE</Text>
            <Pressable onPress={toggleHidden} hitSlop={12} style={({ pressed }) => [{ backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 17, width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}>
              <Ionicons name={hidden ? 'eye-off' : 'eye'} size={18} color="#fff" />
            </Pressable>
          </View>

          <View style={{ height: 54, justifyContent: 'center', marginTop: 6 }}>
            {hidden ? <HiddenAmount amount={total} size={36} color="#fff" /> : <CountUp value={total} size={42} color="#fff" />}
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 20, backgroundColor: 'rgba(0,0,0,0.18)', borderRadius: 18, paddingVertical: 12 }}>
            <Flow icon="arrow-up" label={`Spent in ${month}`} value={sum('expense')} />
            <View style={{ width: 1, height: 30, backgroundColor: 'rgba(255,255,255,0.16)' }} />
            <Flow icon="arrow-down" label="Received" value={sum('income')} />
          </View>
        </LinearGradient>
      </View>

      {/* Quick actions in one bar. */}
      <View style={[s.card, { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 10, paddingVertical: 14 }]}>
        {QUICK.map((q) => (
          <Tap key={q.type} onPress={() => router.push({ pathname: '/entry', params: { type: q.type } })} outerStyle={{ flex: 1 }} style={{ alignItems: 'center', gap: 7 }}>
            <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: TYPE_STYLE[q.type].color + '22', alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={q.icon} size={21} color={TYPE_STYLE[q.type].color} />
            </View>
            <Text style={{ color: colors.text, fontSize: 11.5, fontWeight: '600' }} numberOfLines={1}>{q.label}</Text>
          </Tap>
        ))}
      </View>

      {/* Accounts as a grid of tiles. */}
      <View style={{ gap: 10 }}>
        <Text style={[s.groupTitle, { paddingHorizontal: 4 }]}>Accounts</Text>
        {data && !accounts.length ? (
          <View style={s.group}>
            <Row icon="wallet" label="No accounts yet" sub="Add them in Settings → Accounts" onPress={() => router.push('/settings')} last />
          </View>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {accounts.map((a) => {
              const c = accountColor(a.id);
              return (
                <View key={a.id} style={[s.card, { flexBasis: '47%', flexGrow: 1, padding: 16, gap: 14 }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: c + '26', alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ color: c, fontWeight: '800', fontSize: 15 }}>{a.name[0]?.toUpperCase()}</Text>
                    </View>
                    <Text style={{ flex: 1, color: colors.text, fontSize: 15, fontWeight: '700' }} numberOfLines={1}>{a.name}</Text>
                  </View>
                  <View style={{ height: 26, justifyContent: 'center' }}>
                    {hidden ? <HiddenAmount amount={a.balance} size={17} /> : <CountUp value={a.balance} size={20} />}
                  </View>
                  {/* Accent line in the account's colour. */}
                  <View style={{ height: 3, borderRadius: 2, backgroundColor: c, opacity: 0.55, width: 28 }} />
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* People who owe you, with their avatars overlapping. */}
      {owed > 0 && (
        <Tap onPress={() => router.navigate('/people')} style={[s.card, { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 16 }]}>
          <View style={{ flexDirection: 'row' }}>
            {owing.slice(0, 3).map((p, i) => (
              <View key={p.id} style={{ marginLeft: i ? -12 : 0, borderRadius: 22, borderWidth: 2, borderColor: colors.card, backgroundColor: colors.card }}>
                <Avatar name={p.name} id={p.id} size={38} />
              </View>
            ))}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 13.5, fontWeight: '600', opacity: 0.85 }}>{owing.length} {owing.length === 1 ? 'person owes' : 'people owe'} you</Text>
            <Money value={owed} size={20} />
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.faint} />
        </Tap>
      )}

      {data && !recent.length ? (
        <Empty icon="receipt-outline" title="No entries this month" text="Tap + to add your first one." />
      ) : (
        <Group title="Recent activity" action={<TextAction label="See all" onPress={() => router.navigate('/history')} />}>
          {recent.map((e, i) => <EntryRow key={e.id} e={e} last={i === recent.length - 1} />)}
        </Group>
      )}
    </Screen>
  );
}

function Flow({ icon, label, value }: { icon: 'arrow-up' | 'arrow-down'; label: string; value: number }) {
  return (
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 }}>
      <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={15} color="#fff" />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 11.5, fontWeight: '600' }} numberOfLines={1}>{label}</Text>
        <Money value={value} size={16} color="#fff" />
      </View>
    </View>
  );
}

// Next to Settings: is everything in the database? Spins while uploading; a crossed-out cloud while
// changes made offline are still only on this phone. Tap to upload now and refresh.
function SyncButton({ onDone }: { onDone: () => void }) {
  const [state, setState] = useState<SyncState>(getSyncState());
  const [busy, setBusy] = useState(false);
  useEffect(() => onSyncState(setState), []);
  const spin = useRef(new Animated.Value(0)).current;
  const spinning = busy || state === 'syncing';
  useEffect(() => {
    if (!spinning) return;
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => { loop.stop(); spin.setValue(0); };
  }, [spinning]);

  const press = async () => {
    if (busy) return;
    setBusy(true);
    const started = Date.now();
    await sync();
    onDone();
    // Spin for at least a moment so a quick sync is still visible.
    setTimeout(() => setBusy(false), Math.max(0, 700 - (Date.now() - started)));
  };

  const offline = state === 'pending' && !spinning;
  return (
    <Pressable
      onPress={press}
      hitSlop={8}
      style={({ pressed }) => [{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.glass, borderWidth: 1, borderColor: offline ? colors.red + '66' : colors.border, alignItems: 'center', justifyContent: 'center' }, pressed && { backgroundColor: colors.pressed }]}
    >
      <Animated.View style={{ transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
        <Ionicons name={offline ? 'cloud-offline-outline' : 'sync'} size={20} color={offline ? colors.red : spinning ? colors.accent : colors.text} />
      </Animated.View>
    </Pressable>
  );
}
