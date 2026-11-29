import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import colors from '../constants/colors';
import { useLiv } from '../state/LivContext';
import { computeLivScore, type LivScoreData } from '../lib/livScore';

const C = colors.light;

/** Sage for 100, gold when close, rose below that. */
function tone(score: number) {
  if (score === 100) return { ring: C.sage, fill: '#E6EEE6', text: '#3F5C43' };
  if (score >= 75) return { ring: C.gold, fill: '#F6EED8', text: '#7A5E1C' };
  return { ring: '#B9776F', fill: '#F5E4E1', text: '#7E3F38' };
}

/** Compact Liv Score for every product list. */
export function LivScoreBadge({ data }: { data?: LivScoreData }) {
  const { prefs } = useLiv();
  const result = computeLivScore(data, prefs.ingredientSettings);
  if (result.status === 'not_applicable') return null;
  if (result.status === 'no_ingredients') return <View style={st.badgeEmpty} accessibilityLabel="No Liv Score yet"><Text style={st.badgeEmptyText}>No score yet</Text></View>;
  if (result.status === 'not_for_you') return <View style={[st.badge, st.badgeAvoid]} accessibilityLabel="Not for you: contains something you avoid"><Text style={st.avoidText}>Not for{'\n'}you</Text></View>;
  const colorsFor = tone(result.score);
  return <View style={[st.badge, { backgroundColor: colorsFor.fill, borderColor: colorsFor.ring }]} accessibilityLabel={`Liv Score ${result.score} out of 100`}>
    <Text style={[st.badgeNumber, { color: colorsFor.text }]}>{result.score}</Text>
    <Text style={[st.badgeLabel, { color: colorsFor.text }]}>Liv</Text>
  </View>;
}

/** Full Liv Score on a product page, with every point explained. */
export function LivScoreCard({ data }: { data?: LivScoreData }) {
  const router = useRouter();
  const { prefs } = useLiv();
  const [showMethod, setShowMethod] = useState(false);
  const result = computeLivScore(data, prefs.ingredientSettings);
  if (result.status === 'not_applicable') return null;
  const personalize = <Pressable onPress={() => router.push('/liv-score')} accessibilityRole="button" style={st.personalize}>
    <Text style={st.personalizeText}>{result.status !== 'no_ingredients' && result.personalized ? 'Adjust your preferences' : 'Personalize your Liv Score'}</Text>
  </Pressable>;

  if (result.status === 'no_ingredients') return <View style={st.card}>
    <View style={st.cardTop}><View style={[st.ring, st.ringEmpty]}><Text style={[st.ringNumber, { color: C.mutedForeground }]}>?</Text></View>
      <View style={{ flex: 1 }}><Text style={st.title}>Liv Score</Text><Text style={st.label}>No score yet. Liv doesn’t have a complete ingredient list for this product.</Text></View></View>
  </View>;

  if (result.status === 'not_for_you') return <View style={st.card}>
    <View style={st.cardTop}><View style={[st.ring, st.badgeAvoid]}><Text style={st.avoidBig}>Not for you</Text></View>
      <View style={{ flex: 1 }}><Text style={st.title}>Your Liv Score</Text><Text style={st.label}>Contains something you’ve chosen to always avoid:</Text></View></View>
    {result.conflicts.map((item) => <Text key={item.label} style={st.reason}>{item.label}: {item.term}</Text>)}
    {!!data?.basis && <Text style={st.basis}>{data.basis}</Text>}
    {personalize}
  </View>;

  const colorsFor = tone(result.score);
  return <View style={st.card}>
    <View style={st.cardTop}>
      <View style={[st.ring, { borderColor: colorsFor.ring, backgroundColor: colorsFor.fill }]}><Text style={[st.ringNumber, { color: colorsFor.text }]}>{result.score}</Text></View>
      <View style={{ flex: 1 }}>
        <Text style={st.title}>{result.personalized ? 'Your Liv Score' : 'Liv Score'}</Text>
        <Text style={st.label}>{result.score === 100 ? (result.personalized ? 'Nothing you avoid, and it meets Liv’s standard.' : 'Meets the Liv Clean Standard.') : 'Points off for:'}</Text>
      </View>
    </View>
    {result.reasons.map((item) => <View key={item.label} style={st.deduction}>
      <Text style={st.points}>{item.points ? `−${item.points}` : '0'}</Text>
      <Text style={st.deductionText}>{item.label} ({item.term}). {item.why}</Text>
    </View>)}
    {!!data?.basis && <Text style={st.basis}>{data.basis}</Text>}
    {personalize}
    <Pressable onPress={() => setShowMethod(!showMethod)} accessibilityRole="button" accessibilityState={{ expanded: showMethod }} hitSlop={6}>
      <Text style={st.methodLink}>{showMethod ? 'Hide how it works' : 'How the Liv Score works'}</Text>
    </Pressable>
    {showMethod && <Text style={st.method}>
      Liv reads the product’s published ingredient list. Everyone starts with Liv’s default: the Liv Clean Standard (formaldehyde-releasing preservatives and triclosan take off 25 points, sulfates, parabens, and undisclosed fragrance 15, synthetic dyes 10), plus ingredients tied to specific regulatory actions, like PFAS and hydroquinone (25), oxybenzone, MI, and BHA (15), and DEA, cyclic silicones, and talc (10). Every group is explained under Your Liv Score. You can set any ingredient group to must avoid, prefer to avoid (counts more), or don’t mind (doesn’t count). Your settings stay on your phone. The score reflects preferences and Liv’s standard, not a safety rating, and products without a complete ingredient list aren’t scored.
    </Text>}
  </View>;
}

const st = StyleSheet.create({
  badge: { alignItems: 'center', justifyContent: 'center', width: 46, height: 46, borderRadius: 23, borderWidth: 2 },
  badgeNumber: { fontFamily: 'Manrope_700Bold', fontSize: 16, lineHeight: 18 },
  badgeLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 8, marginTop: -1 },
  badgeAvoid: { backgroundColor: '#F5E4E1', borderColor: '#B9776F', borderWidth: 2 },
  avoidText: { fontFamily: 'Inter_700Bold', fontSize: 8, lineHeight: 10, color: '#7E3F38', textAlign: 'center' },
  badgeEmpty: { borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 4 },
  badgeEmptyText: { fontFamily: 'Inter_500Medium', fontSize: 10, color: C.mutedForeground },
  card: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 20, padding: 16, marginVertical: 12 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  ring: { width: 68, height: 68, borderRadius: 34, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  ringEmpty: { borderColor: C.border, backgroundColor: C.muted },
  ringNumber: { fontFamily: 'Manrope_700Bold', fontSize: 26 },
  avoidBig: { fontFamily: 'Inter_700Bold', fontSize: 11, color: '#7E3F38', textAlign: 'center' },
  title: { fontFamily: 'Manrope_700Bold', fontSize: 17, color: C.foreground },
  label: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19, color: C.foreground, marginTop: 2 },
  reason: { fontFamily: 'Inter_500Medium', fontSize: 13, color: '#7E3F38', marginTop: 8 },
  deduction: { flexDirection: 'row', gap: 10, marginTop: 10 },
  points: { fontFamily: 'Inter_700Bold', fontSize: 13, color: '#7E3F38', width: 34 },
  deductionText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19, color: C.foreground },
  basis: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18, color: C.mutedForeground, marginTop: 12 },
  personalize: { alignSelf: 'flex-start', backgroundColor: C.lavender, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, marginTop: 12 },
  personalizeText: { fontFamily: 'Inter_600SemiBold', fontSize: 13, color: C.primary },
  methodLink: { fontFamily: 'Inter_600SemiBold', fontSize: 12, color: C.primary, marginTop: 12 },
  method: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18, color: C.foreground, marginTop: 6 },
});
