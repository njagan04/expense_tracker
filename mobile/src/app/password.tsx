import { useState } from 'react';
import { Alert, StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { api, saveToken } from '../lib/api';
import { colors, showError } from '../lib/util';
import { Group, ModalScreen, s } from '../components/ui';

// Change your password: current one first, then the new one twice.
export default function PasswordScreen() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (next.length < 8) return Alert.alert('New password must be at least 8 characters');
    if (next !== again) return Alert.alert('The new passwords do not match');
    setBusy(true);
    try {
      const { token } = await api<{ token: string }>('/password', 'POST', { current, password: next });
      await saveToken(token);
      Alert.alert('Password changed', 'Other phones logged in to your account have been logged out.');
      router.back();
    } catch (e) {
      showError(e);
      setBusy(false);
    }
  };

  const field = (placeholder: string, value: string, onChange: (v: string) => void, autoFocus = false) => (
    <TextInput
      style={s.input}
      placeholder={placeholder}
      placeholderTextColor={colors.muted}
      secureTextEntry
      autoCapitalize="none"
      autoCorrect={false}
      autoFocus={autoFocus}
      value={value}
      onChangeText={onChange}
    />
  );

  return (
    <ModalScreen title="Change Password" onDone={save} doneDisabled={busy || !current || !next || !again}>
      <Group title="Current password">{field('Current password', current, setCurrent, true)}</Group>
      <Group title="New password" footer="At least 8 characters.">
        {field('New password', next, setNext)}
        <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: 16 }} />
        {field('Type it again', again, setAgain)}
      </Group>
    </ModalScreen>
  );
}
