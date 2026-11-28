import { useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { api, type Category, type Summary } from '../lib/api';
import { categoryStyle, colors, showError } from '../lib/util';
import { Empty, Group, ModalScreen, s, Segmented, Tile, useFocusData } from '../components/ui';

// Your own categories: add, rename, delete, and give any of them subcategories (one level, e.g. Food -> Lunch).
export default function Categories() {
  const { data, reload } = useFocusData(() => api<Summary>('/summary'));
  const [kind, setKind] = useState<Category['kind']>('expense');
  const [name, setName] = useState('');
  const [open, setOpen] = useState<number | null>(null); // category showing its subcategories
  const [sub, setSub] = useState('');
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);

  const all = (data?.categories ?? []).filter((c) => (c.kind ?? 'expense') === kind);
  const tops = all.filter((c) => !c.parent_id).sort((a, b) => a.name.localeCompare(b.name));
  const subsOf = (id: number) => all.filter((c) => c.parent_id === id).sort((a, b) => a.name.localeCompare(b.name));
  const preview = categoryStyle(name || null);

  const add = async (label: string, parent_id: number | null) => {
    if (!label.trim()) return;
    try {
      await api('/categories', 'POST', { name: label, kind, parent_id });
      parent_id ? setSub('') : setName('');
      reload();
    } catch (e) {
      showError(e);
    }
  };

  const rename = async () => {
    if (!editing) return;
    const { id, text } = editing;
    setEditing(null);
    if (!text.trim() || text.trim() === all.find((c) => c.id === id)?.name) return;
    await api('/categories', 'PATCH', { id, name: text }).then(reload, showError);
  };

  const remove = (c: Category) =>
    Alert.alert(`Delete "${c.name}"?`, (c.parent_id ? '' : subsOf(c.id).length ? 'Its subcategories are deleted too. ' : '') + 'Entries keep their amount but lose this category.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => api(`/categories?id=${c.id}`, 'DELETE').then(reload, showError) },
    ]);

  // Category name that turns into a text box when tapped (tap, type, press done).
  const nameView = (c: Category, style?: object) =>
    editing?.id === c.id ? (
      <TextInput
        style={[s.rowLabel, { flex: 1, padding: 0 }, style]}
        value={editing.text}
        onChangeText={(text) => setEditing({ id: c.id, text })}
        onSubmitEditing={rename}
        onBlur={rename}
        autoFocus
        maxLength={40}
        returnKeyType="done"
      />
    ) : (
      <Pressable onPress={() => setEditing({ id: c.id, text: c.name })} style={{ flex: 1 }} hitSlop={6}>
        <Text style={[s.rowLabel, style]} numberOfLines={1}>{c.name}</Text>
      </Pressable>
    );

  return (
    <ModalScreen title="Categories">
      <Segmented<Category['kind']> options={[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }]} value={kind} onChange={(k) => { setKind(k); setOpen(null); }} />

      <Group title={kind === 'income' ? 'New income category' : 'New expense category'}>
        <View style={s.row}>
          <Tile icon={preview.icon} color={name ? preview.color : colors.faint} />
          <View style={s.rowBody}>
            <TextInput
              style={{ flex: 1, fontSize: 16, color: colors.text }}
              placeholder="Name"
              placeholderTextColor={colors.muted}
              value={name}
              onChangeText={setName}
              onSubmitEditing={() => add(name, null)}
              maxLength={40}
              returnKeyType="done"
            />
            <Pressable onPress={() => add(name, null)} disabled={!name.trim()} hitSlop={10}>
              <Ionicons name="add-circle" size={28} color={name.trim() ? colors.accent : colors.faint} />
            </Pressable>
          </View>
        </View>
      </Group>

      {data && !tops.length ? (
        <Empty icon="pricetags-outline" title="No categories" text="Add one above." />
      ) : (
        <Group title={`${tops.length} ${kind} categories`} footer="Tap a name to rename it. Tap the arrow to add subcategories.">
          {tops.map((c, i) => {
            const st = categoryStyle(c.name);
            const subs = subsOf(c.id);
            const isOpen = open === c.id;
            return (
              <View key={c.id}>
                <View style={s.row}>
                  <Tile icon={st.icon} color={st.color} />
                  <View style={[s.rowBody, !isOpen && i < tops.length - 1 && s.rowSeparator]}>
                    {nameView(c)}
                    <Pressable onPress={() => { setOpen(isOpen ? null : c.id); setSub(''); }} hitSlop={10} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      {subs.length > 0 && <Text style={{ color: colors.muted, fontSize: 13 }}>{subs.length}</Text>}
                      <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
                    </Pressable>
                    <Pressable onPress={() => remove(c)} hitSlop={10} style={{ marginLeft: 18 }}>
                      <Ionicons name="remove-circle" size={22} color={colors.red} />
                    </Pressable>
                  </View>
                </View>

                {isOpen && (
                  <View style={[{ paddingBottom: 6 }, i < tops.length - 1 && s.rowSeparator]}>
                    {subs.map((x) => (
                      <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 64, paddingRight: 16, paddingVertical: 10 }}>
                        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: st.color }} />
                        {nameView(x, { fontSize: 15 })}
                        <Pressable onPress={() => remove(x)} hitSlop={10} style={{ marginLeft: 18 }}>
                          <Ionicons name="remove-circle-outline" size={20} color={colors.red} />
                        </Pressable>
                      </View>
                    ))}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 64, paddingRight: 16, paddingVertical: 6 }}>
                      <Ionicons name="add" size={16} color={colors.accent} />
                      <TextInput
                        style={{ flex: 1, fontSize: 15, color: colors.text, paddingVertical: 6 }}
                        placeholder={`Add to ${c.name}, e.g. ${kind === 'expense' ? 'Lunch' : 'Bonus'}`}
                        placeholderTextColor={colors.muted}
                        value={sub}
                        onChangeText={setSub}
                        onSubmitEditing={() => add(sub, c.id)}
                        maxLength={40}
                        returnKeyType="done"
                      />
                      {!!sub.trim() && (
                        <Pressable onPress={() => add(sub, c.id)} hitSlop={10}>
                          <Ionicons name="checkmark-circle" size={24} color={colors.accent} />
                        </Pressable>
                      )}
                    </View>
                  </View>
                )}
              </View>
            );
          })}
        </Group>
      )}
    </ModalScreen>
  );
}
