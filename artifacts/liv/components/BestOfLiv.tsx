import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import colors from '../constants/colors';
import { Button, Header, Page } from './LivScreens';
import { LivScoreBadge } from './LivScore';
import { fetchCollection, formatDate, usd, type Collection, type Pick } from '../lib/bestOfLiv';

const C = colors.light;

// ---------- Collection page ----------

export function CollectionScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const [collection, setCollection] = useState<Collection | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [showCriteria, setShowCriteria] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    fetchCollection(String(slug)).then(setCollection).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Liv couldn't load this collection."));
  }, [slug]);

  if (error) return <Page><Header title="The Best of Liv" back/><Text style={st.message}>{error}</Text></Page>;
  if (collection === undefined) return <Page><Header title="The Best of Liv" back/><ActivityIndicator color={C.primary} style={{ marginTop: 40 }}/></Page>;
  if (collection === null) return <Page><Header title="The Best of Liv" back/><Text style={st.message}>This collection isn't published yet. Check back soon.</Text></Page>;

  return <Page>
    <Header title="The Best of Liv" back/>
    <Text style={st.title} accessibilityRole="header">{collection.title}</Text>
    <Text style={st.intro}>{collection.intro}</Text>
    <Text style={st.reviewed}>Reviewed {formatDate(collection.reviewedOn)}. Next review by {formatDate(collection.nextReviewBy)}.</Text>

    <Pressable onPress={() => setShowCriteria(!showCriteria)} accessibilityRole="button" accessibilityState={{ expanded: showCriteria }} style={st.criteriaToggle}>
      <Text style={st.criteriaToggleText}>How we chose</Text>
      <Feather name={showCriteria ? 'chevron-up' : 'chevron-down'} size={18} color={C.primary}/>
    </Pressable>
    {showCriteria && <View style={st.criteria}>
      {collection.criteria.map((line) => <View key={line} style={st.criteriaRow}><View style={st.criteriaDot}/><Text style={st.criteriaText}>{line}</Text></View>)}
    </View>}

    {collection.picks.map((pick) => <PickCard key={pick.id} pick={pick} open={open === pick.id} onToggle={() => setOpen(open === pick.id ? null : pick.id)}/>)}

    <Text style={st.footer}>Picks are chosen by Liv's editor and checked against the Liv Clean Standard by Liv. Prices change often, so check before you buy. Personalized Liv Scores are coming soon.</Text>
  </Page>;
}

function SourceLink({ source, prefix = 'Source' }: { source: { label: string; url: string }; prefix?: string }) {
  return <Pressable onPress={() => void Linking.openURL(source.url)} accessibilityRole="link" hitSlop={6}>
    <Text style={st.source}>{prefix}: {source.label}</Text>
  </Pressable>;
}

function PickCard({ pick, open, onToggle }: { pick: Pick; open: boolean; onToggle: () => void }) {
  const router = useRouter();
  return <View style={st.card}>
    <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${pick.pickFor}: ${pick.brand} ${pick.name}`} style={st.cardTop}>
      {pick.imageUrl
        ? <Image source={{ uri: pick.imageUrl }} style={st.thumb} resizeMode="contain" accessibilityLabel={`Product image for ${pick.brand} ${pick.name}`}/>
        : <View style={[st.thumb, st.thumbEmpty]}><Feather name="droplet" size={20} color={C.taupe}/></View>}
      <View style={{ flex: 1 }}>
        <Text style={st.pickFor}>{pick.pickFor}</Text>
        <Text style={st.brand}>{pick.brand}</Text>
        <Text style={st.name}>{pick.name}</Text>
        <View style={st.badge}><View style={st.badgeDot}/><Text style={st.badgeText}>Meets the Liv Clean Standard</Text></View>
        <Text style={st.price}>{usd(pick.price.usd)} for {pick.size.label}, {usd(pick.pricePerFlOz)} per fl oz</Text>
        <Text style={st.meta}>{pick.fragrance}</Text>
      </View>
      <View style={{ alignItems: 'center', gap: 8 }}>
        <LivScoreBadge data={pick.livScore}/>
        <Feather name={open ? 'chevron-up' : 'chevron-down'} size={20} color={C.mutedForeground}/>
      </View>
    </Pressable>

    {open && <View style={st.detail}>
      <Text style={st.detailHeading}>Why we picked it</Text>
      <Text style={st.body}>{pick.whyPicked}</Text>

      <Text style={st.detailHeading}>How it meets the standard</Text>
      {pick.cleanStandard.checks.map((check) => <View key={check.requirement} style={st.checkRow}>
        <Feather name="check" size={14} color={C.sage}/><Text style={st.checkText}>{check.requirement}</Text>
      </View>)}

      <Text style={st.detailHeading}>Ingredients</Text>
      <Text style={st.ingredients}>{pick.ingredients.text}</Text>
      {!!pick.ingredients.note && <Text style={st.note}>{pick.ingredients.note}</Text>}
      <SourceLink source={pick.ingredients.source}/>

      {pick.ingredientNotes.length > 0 && <>
        <Text style={st.detailHeading}>Ingredient notes</Text>
        {pick.ingredientNotes.map((line) => <Text key={line} style={st.body}>{line}</Text>)}
      </>}

      {pick.certifications.length > 0 && <>
        <Text style={st.detailHeading}>Certifications</Text>
        {pick.certifications.map((item) => <View key={item.name} style={{ marginBottom: 6 }}><Text style={st.body}>{item.name}</Text><SourceLink source={item.source}/></View>)}
      </>}

      {pick.facts.map((fact) => <View key={fact.label} style={{ marginTop: 12 }}>
        <Text style={st.factLabel}>{fact.label}</Text>
        <Text style={st.body}>{fact.value}</Text>
        <SourceLink source={fact.source}/>
      </View>)}

      {pick.considerations.length > 0 && <>
        <Text style={st.detailHeading}>Things to consider</Text>
        {pick.considerations.map((line) => <Text key={line} style={st.body}>{line}</Text>)}
      </>}

      <View style={{ marginTop: 12 }}><SourceLink source={pick.price.source} prefix={`Price checked ${formatDate(pick.price.checkedOn)}`}/></View>
      {!!pick.imageAttribution && <Text style={st.note}>{pick.imageAttribution}</Text>}

      <View style={st.actions}>
        {pick.catalogProductId && <Button title="View product" icon="box" secondary onPress={() => router.push(`/product/${pick.catalogProductId}`)}/>}
        <Button title="Ask Liv about this" icon="message-circle" onPress={() => router.push({ pathname: '/ask', params: { q: `What should I know about ${pick.brand} ${pick.name}?` } })}/>
      </View>
    </View>}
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

  message: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 21, color: C.mutedForeground, marginTop: 24 },
  title: { fontFamily: 'Manrope_700Bold', fontSize: 30, letterSpacing: -0.9, color: C.foreground, marginTop: 4 },
  intro: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 21, color: C.foreground, marginTop: 6 },
  reviewed: { fontFamily: 'Inter_400Regular', fontSize: 12, color: C.mutedForeground, marginTop: 8 },
  criteriaToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.border, paddingVertical: 12, marginTop: 16 },
  criteriaToggleText: { fontFamily: 'Inter_600SemiBold', fontSize: 14, color: C.primary },
  criteria: { paddingVertical: 10 },
  criteriaRow: { flexDirection: 'row', gap: 10, marginBottom: 8 },
  criteriaDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.sage, marginTop: 7 },
  criteriaText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19, color: C.foreground },

  card: { backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.border, marginTop: 14, overflow: 'hidden' },
  cardTop: { flexDirection: 'row', gap: 12, padding: 14 },
  thumb: { width: 64, height: 64, borderRadius: 14, backgroundColor: C.background },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: C.muted },
  pickFor: { fontFamily: 'Manrope_700Bold', fontSize: 16, lineHeight: 21, color: C.primary },
  brand: { fontFamily: 'Inter_600SemiBold', fontSize: 12, color: '#8A7A66', marginTop: 6 },
  name: { fontFamily: 'Inter_600SemiBold', fontSize: 15, lineHeight: 20, color: C.foreground },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: '#E6EEE6', borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4, marginTop: 8 },
  badgeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.sage },
  badgeText: { fontFamily: 'Inter_600SemiBold', fontSize: 11, color: '#3F5C43' },
  price: { fontFamily: 'Inter_500Medium', fontSize: 13, color: C.foreground, marginTop: 8 },
  meta: { fontFamily: 'Inter_400Regular', fontSize: 12, color: C.mutedForeground, marginTop: 2 },

  detail: { backgroundColor: C.lavender, padding: 16, borderTopWidth: 1, borderTopColor: C.lavenderBorder },
  detailHeading: { fontFamily: 'Manrope_700Bold', fontSize: 14, color: C.primary, marginTop: 14, marginBottom: 6 },
  body: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 20, color: C.foreground },
  ingredients: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 19, color: C.foreground },
  note: { fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 17, color: C.mutedForeground, marginTop: 4 },
  source: { fontFamily: 'Inter_500Medium', fontSize: 11, lineHeight: 17, color: C.primary, textDecorationLine: 'underline', marginTop: 4 },
  factLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 12, color: '#8A7A66' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  checkText: { fontFamily: 'Inter_400Regular', fontSize: 13, color: C.foreground },
  actions: { gap: 9, marginTop: 16 },
  footer: { fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 17, color: C.mutedForeground, marginTop: 20, marginBottom: 10 },
});
