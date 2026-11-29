import { useCallback, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { api } from '../lib/api';
import { colors, heroGradient } from '../lib/util';
import { Button, s } from './ui';

// Messages from the app owner (sent with `npm run announce` on the server):
// a dot on the Settings button while unread, and the message itself in Settings (above Log out).

type Message = { id: number; title: string; body: string; link: string | null; link_label: string | null; below_version: string | null };

const SEEN = 'announcement_seen'; // last message id opened in Settings (clears the dot)

// "1.2.0" < "1.10.0"
const older = (a: string, b: string) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  return false;
};

async function latest(): Promise<Message | null> {
  const { announcement: a } = await api<{ announcement: Message | null }>('/announcement');
  // Aimed at older versions only: a phone already on the new version doesn't need it.
  if (a?.below_version && !older(Constants.expoConfig?.version ?? '0.0.0', a.below_version)) return null;
  return a;
}

// The current message and whether it is unread; checked each time the screen is shown.
export function useAnnouncement() {
  const [state, setState] = useState<{ msg: Message | null; unread: boolean }>({ msg: null, unread: false });
  useFocusEffect(useCallback(() => {
    (async () => {
      const msg = await latest();
      const seen = await SecureStore.getItemAsync(SEEN);
      setState({ msg, unread: !!msg && Number(seen) !== msg.id });
    })().catch(() => {}); // offline: keep what we had
  }, []));
  return {
    ...state,
    markRead: () => { if (state.msg) SecureStore.setItemAsync(SEEN, String(state.msg.id)).catch(() => {}); },
  };
}

// Red dot for the corner of the Settings button.
export const Dot = () => (
  <View pointerEvents="none" style={{ position: 'absolute', top: 1, right: 1, width: 11, height: 11, borderRadius: 6, backgroundColor: colors.red, borderWidth: 2, borderColor: colors.bg }} />
);

// The message card in Settings (stays until the owner takes the message down).
export function AnnouncementCard({ msg }: { msg: Message }) {
  return (
    <View style={[s.card, { gap: 12, borderColor: colors.accent + '55' }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <LinearGradient colors={heroGradient} style={{ width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="megaphone" size={19} color={colors.onAccent} />
        </LinearGradient>
        <Text style={{ flex: 1, color: colors.text, fontSize: 17, fontWeight: '800' }}>{msg.title}</Text>
      </View>
      <Text style={{ color: colors.muted, fontSize: 14.5, lineHeight: 21 }}>{msg.body}</Text>
      {!!msg.link && <Button label={msg.link_label ?? 'Open'} onPress={() => Linking.openURL(msg.link!).catch(() => {})} />}
    </View>
  );
}
