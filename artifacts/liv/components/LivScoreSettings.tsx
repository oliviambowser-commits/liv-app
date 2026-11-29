import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import colors from '../constants/colors';
import { useLiv } from '../state/LivContext';
import { GROUPS, pointsFor, type IngredientSettings, type Setting } from '../lib/livScore';
import { Header, Page } from './LivScreens';

const C = colors.light;
const OPTIONS: Array<{ value: Setting; label: string }> = [
  { value: 'must', label: 'Must avoid' },
  { value: 'prefer', label: 'Prefer to avoid' },
  { value: 'default', label: 'Liv’s default' },
  { value: 'dontMind', label: 'Don’t mind' },
];

/** Where people tell Liv what matters to them. Saved only on this phone. */
export function LivScoreSettingsScreen() {
  const { prefs, setPrefs } = useLiv();
  const settings: IngredientSettings = prefs.ingredientSettings ?? {};
  const choose = (key: keyof IngredientSettings, value: Setting) => setPrefs({ ...prefs, ingredientSettings: { ...settings, [key]: value } });
  const reset = () => setPrefs({ ...prefs, ingredientSettings: {} });

  return <Page>
    <Header title="Your Liv Score" back/>
    <Text style={st.title}>What matters to you?</Text>
    <Text style={st.intro}>Your Liv Score starts from Liv’s default and changes with your choices here. They’re saved on this phone only.</Text>
    {GROUPS.map((group) => {
      const current = settings[group.key] ?? 'default';
      const effect = current === 'must' ? 'Products with this show “Not for you.”'
        : `Points off when found: ${pointsFor(group.key, current)}${current === 'default' && group.defaultPoints === 0 ? ' (Liv’s default doesn’t count this)' : ''}.`;
      return <View key={group.key} style={st.group}>
        <Text style={st.groupLabel}>{group.label}</Text>
        <Text style={st.groupDescription}>{group.description}</Text>
        <View style={st.options}>{OPTIONS.map((option) => <Pressable key={option.value} onPress={() => choose(group.key, option.value)} accessibilityRole="button" accessibilityState={{ selected: current === option.value }} accessibilityLabel={`${group.label}: ${option.label}`} style={[st.option, current === option.value && st.optionActive]}>
          <Text style={[st.optionText, current === option.value && st.optionTextActive]}>{option.label}</Text>
        </Pressable>)}</View>
        <Text style={st.effect}>{effect}</Text>
      </View>;
    })}
    <Pressable onPress={reset} accessibilityRole="button" style={st.reset}><Text style={st.resetText}>Reset to Liv’s defaults</Text></Pressable>
  </Page>;
}

const st = StyleSheet.create({
  title: { fontFamily: 'Manrope_700Bold', fontSize: 27, letterSpacing: -0.8, color: C.foreground },
  intro: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 21, color: C.foreground, marginTop: 6, marginBottom: 8 },
  group: { borderTopWidth: 1, borderTopColor: C.border, paddingVertical: 16 },
  groupLabel: { fontFamily: 'Manrope_700Bold', fontSize: 15, color: C.foreground },
  groupDescription: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18, color: C.mutedForeground, marginTop: 2 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 10 },
  option: { borderWidth: 1, borderColor: C.border, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: C.card },
  optionActive: { backgroundColor: C.primary, borderColor: C.primary },
  optionText: { fontFamily: 'Inter_500Medium', fontSize: 12, color: C.foreground },
  optionTextActive: { color: C.primaryForeground },
  effect: { fontFamily: 'Inter_400Regular', fontSize: 11, color: C.mutedForeground, marginTop: 8 },
  reset: { alignSelf: 'flex-start', marginTop: 10, marginBottom: 30 },
  resetText: { fontFamily: 'Inter_600SemiBold', fontSize: 13, color: C.primary },
});
