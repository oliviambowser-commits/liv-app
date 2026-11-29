import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import colors from '../constants/colors';
import { fetchCollections, type CollectionSummary } from '../lib/bestOfLiv';

const C = colors.light;
const GROUPS: CollectionSummary['group'][] = ['Skincare', 'Body, Hair & Personal Care', 'Home', 'Wellness & Living'];

/** The Best of Liv module on the home screen. Kept separate from the collection page so imports run one way. */
export function BestOfLivSection() {
  const router = useRouter();
  const [collections, setCollections] = useState<CollectionSummary[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = () => {
    setFailed(false);
    fetchCollections().then(setCollections).catch(() => setFailed(true));
  };
  useEffect(load, []);

  const published = (collections ?? []).filter((item) => item.status === 'published');

  return <View style={st.panel}>
    <Text style={st.panelTitle} accessibilityRole="header">The Best of Liv</Text>
    <Text style={st.panelTagline}>The best, for you.</Text>

    {!collections && !failed && <ActivityIndicator color={C.primaryForeground} style={{ marginVertical: 18 }}/>}
    {failed && <Pressable onPress={load} accessibilityRole="button" style={st.retry}><Text style={st.retryText}>Collections couldn't load. Try again</Text></Pressable>}

    {published.map((item) => <Pressable key={item.slug} onPress={() => router.push(`/best-of-liv/${item.slug}`)} accessibilityRole="button" accessibilityLabel={`Open ${item.title}, ${item.pickCount} picks`} style={({ pressed }) => [st.featured, pressed && { opacity: 0.9 }]}>
      <View style={{ flex: 1 }}>
        <Text style={st.featuredTitle}>{item.title}</Text>
        <Text style={st.featuredMeta}>{item.pickCount} picks that meet the Liv Clean Standard</Text>
      </View>
      <Feather name="chevron-right" size={20} color={C.primary}/>
    </Pressable>)}

    {collections && GROUPS.map((group) => {
      const inGroup = collections.filter((item) => item.group === group);
      return <View key={group} style={st.group}>
        <Text style={st.groupTitle}>{group}</Text>
        <View style={st.chips}>
          {inGroup.map((item) => item.status === 'published'
            ? <Pressable key={item.slug} onPress={() => router.push(`/best-of-liv/${item.slug}`)} accessibilityRole="button" style={st.chipLive}><Text style={st.chipLiveText}>{item.title}</Text></Pressable>
            : <View key={item.slug} accessibilityLabel={`${item.title}, coming soon`} style={st.chipSoon}><Text style={st.chipSoonText}>{item.title}</Text></View>)}
        </View>
      </View>;
    })}
    {collections && <Text style={st.panelNote}>Faded collections are coming soon.</Text>}
  </View>;
}

const st = StyleSheet.create({
  panel: { backgroundColor: C.primary, borderRadius: 24, padding: 18, marginTop: 6, marginBottom: 22 },
  panelTitle: { fontFamily: 'Manrope_700Bold', fontSize: 24, letterSpacing: -0.6, color: C.primaryForeground },
  panelTagline: { fontFamily: 'Inter_400Regular', fontSize: 14, color: '#E5D8E6', marginTop: 2, marginBottom: 14 },
  retry: { paddingVertical: 10 },
  retryText: { fontFamily: 'Inter_600SemiBold', fontSize: 13, color: C.primaryForeground, textDecorationLine: 'underline' },
  panelNote: { fontFamily: 'Inter_400Regular', fontSize: 11, color: '#D8C6DA', marginTop: 10 },
  featured: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.lavender, borderRadius: 16, padding: 14, marginBottom: 6 },
  featuredTitle: { fontFamily: 'Manrope_700Bold', fontSize: 17, color: C.primary },
  featuredMeta: { fontFamily: 'Inter_400Regular', fontSize: 12, color: C.foreground, marginTop: 2 },
  group: { marginTop: 14 },
  groupTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 12, color: '#E5D8E6', marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chipLive: { backgroundColor: C.primaryForeground, borderRadius: 14, paddingHorizontal: 11, paddingVertical: 7 },
  chipLiveText: { fontFamily: 'Inter_600SemiBold', fontSize: 12, color: C.primary },
  chipSoon: { borderWidth: 1, borderColor: 'rgba(248,244,236,0.28)', borderRadius: 14, paddingHorizontal: 11, paddingVertical: 6 },
  chipSoonText: { fontFamily: 'Inter_400Regular', fontSize: 12, color: 'rgba(248,244,236,0.55)' },
});
