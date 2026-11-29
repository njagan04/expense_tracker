import { useEffect, useState } from 'react';
import { BackHandler, Pressable, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Category } from '../lib/api';
import { categoryStyle, colors, type IconName } from '../lib/util';
import { Group, Tile } from './ui';

const COLLAPSED = 6; // two rows of 4 = 6 categories + "Other" + "more" arrow

// Category grid that stays two rows tall however many categories exist.
// Order: your categories (most used first), then "Other" and the more/less arrow at the end.
// Tapping a category that has subcategories swaps the grid for its subcategories.
// New categories are added in Settings → Categories.
export function CategoryPicker({ categories: allCategories, kind, value, onChange }: {
  categories: Category[];
  kind: Category['kind']; // shows only this list (expense or income)
  value: number | null;
  onChange: (id: number | null) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');

  // Expanded, a search box filters the grid; picking a category folds it back (the pick stays in view).
  // An older server sends no kind: treat those as expense categories.
  const all = allCategories.filter((c) => (c.kind ?? 'expense') === kind);
  const categories = all.filter((c) => !c.parent_id);
  const subsOf = (id: number | null) => all.filter((c) => c.parent_id != null && c.parent_id === id);
  // The picked top-level category (value may be one of its subcategories).
  const selTop = all.find((c) => c.id === value)?.parent_id ?? value;
  // Which category's subcategories are showing (an entry saved with a subcategory opens there).
  const [drill, setDrill] = useState<number | null>(() => allCategories.find((c) => c.id === value)?.parent_id ?? null);
  // Back is caught only after you tapped into a category yourself; a saved entry that opens inside
  // its category still closes with one Back.
  const [tapped, setTapped] = useState(false);
  const open = (id: number) => { onChange(id); setDrill(id); setTapped(true); setExpanded(false); setQuery(''); };
  const leave = () => { setDrill(null); setTapped(false); };
  // While inside a category, the phone's Back button returns to the main categories instead of closing the entry.
  useEffect(() => {
    if (drill == null || !tapped) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { leave(); return true; });
    return () => sub.remove();
  }, [drill, tapped]);
  const q = expanded ? query.trim().toLowerCase() : '';
  const match = (c: Category) => !q || [c, ...subsOf(c.id)].some((x) => x.name.toLowerCase().includes(q));
  const other = categories.find((c) => /^others?$/i.test(c.name.trim()));
  const rest = categories.filter((c) => c !== other && match(c));
  const collapsible = expanded || rest.length > COLLAPSED;
  let visible = rest;
  if (collapsible && !expanded) {
    visible = rest.slice(0, COLLAPSED);
    const picked = rest.find((c) => c.id === selTop);
    if (picked && !visible.includes(picked)) visible = [...visible.slice(0, COLLAPSED - 1), picked]; // keep the selection in view
  }
  const hidden = rest.length - visible.length;
  const shown = other && match(other) ? [...visible, other] : visible;
  const pick = (id: number | null) => {
    onChange(id);
    if (id != null) { setExpanded(false); setQuery(''); }
  };
  const toggle = () => { setExpanded((v) => !v); setQuery(''); };

  // Drilled into a category with subcategories: the grid shows Back, the category itself, then its subcategories.
  const parent = drill != null ? categories.find((c) => c.id === drill) : undefined;
  if (parent) {
    const ps = categoryStyle(parent.name);
    // A subcategory uses its own icon when its name is known (Lunch, Bus…), else its parent's.
    const styleOf = (n: string) => { const st = categoryStyle(n); return st.icon === 'pricetag' ? ps : st; };
    return (
      <Group title={`Category · ${parent.name}`}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', padding: 8 }}>
          <Cell label="Back" onPress={leave}>
            <Ghost icon="chevron-back" />
          </Cell>
          {[parent, ...subsOf(parent.id)].map((c) => {
            const st = c === parent ? ps : styleOf(c.name);
            const on = c.id === value;
            return (
              <Cell key={c.id} label={c === parent ? `All ${c.name}` : c.name} active={on} onPress={() => onChange(on ? null : c.id)}>
                <View style={{ borderRadius: 18, padding: 3, borderWidth: 2, borderColor: on ? st.color : 'transparent' }}>
                  <Tile icon={st.icon} color={st.color} size={44} />
                </View>
              </Cell>
            );
          })}
        </View>
      </Group>
    );
  }

  return (
    <Group title="Category">
      {expanded && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, margin: 12, marginBottom: 0, paddingHorizontal: 12, backgroundColor: colors.elevated, borderRadius: 14 }}>
          <Ionicons name="search" size={17} color={colors.muted} />
          <TextInput
            style={{ flex: 1, fontSize: 15.5, color: colors.text, paddingVertical: 10 }}
            placeholder="Search categories"
            placeholderTextColor={colors.muted}
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
          />
          {!!query && <Pressable onPress={() => setQuery('')} hitSlop={10}><Ionicons name="close-circle" size={18} color={colors.muted} /></Pressable>}
        </View>
      )}
      {!!q && !shown.length && <Text style={{ color: colors.muted, textAlign: 'center', paddingTop: 14 }}>No match. Add it in Settings → Categories.</Text>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', padding: 8 }}>
        {shown.map((c) => {
          const st = categoryStyle(c.name);
          const on = c.id === selTop;
          return (
            <Cell key={c.id} label={c.name} active={on} onPress={() => (subsOf(c.id).length ? open(c.id) : pick(on ? null : c.id))}>
              <View style={{ borderRadius: 18, padding: 3, borderWidth: 2, borderColor: on ? st.color : 'transparent' }}>
                <Tile icon={st.icon} color={st.color} size={44} />
              </View>
            </Cell>
          );
        })}
        {collapsible && (
          <Cell label={expanded ? 'Less' : `${hidden} more`} onPress={toggle}>
            <Ghost icon={expanded ? 'chevron-up' : 'chevron-down'} />
          </Cell>
        )}
      </View>
    </Group>
  );
}

function Cell({ label, active, onPress, children }: { label: string; active?: boolean; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ width: '25%', alignItems: 'center', paddingVertical: 8, gap: 6 }, pressed && { opacity: 0.6 }]}>
      {children}
      <Text style={{ fontSize: 12, color: active ? colors.text : colors.muted, fontWeight: active ? '700' : '500' }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

function Ghost({ icon }: { icon: IconName }) {
  return (
    <View style={{ padding: 3 }}>
      <View style={{ width: 44, height: 44, borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.faint, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={22} color={colors.muted} />
      </View>
    </View>
  );
}
