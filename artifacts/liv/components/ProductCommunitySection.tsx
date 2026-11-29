import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import colors from '../constants/colors';
import { listPosts, timeAgo, type Post } from '../lib/community';

const C = colors.light;

/** "What the community says" on a product page. Kept separate so imports run one way. */
export function ProductCommunitySection({ productId, productLabel }: { productId: string; productLabel: string }) {
  const router = useRouter();
  const [posts, setPosts] = useState<Post[] | null>(null);
  useEffect(() => { listPosts({ productId, sort: 'top' }).then((result) => setPosts(result.posts.slice(0, 3))).catch(() => setPosts([])); }, [productId]);

  return <View style={st.section}>
    <Text style={st.heading} accessibilityRole="header">What the community says</Text>
    <Text style={st.note}>Personal experiences from Liv members, not verified evidence.</Text>
    {posts?.length === 0 && <Text style={st.empty}>No one has shared their experience with this yet.</Text>}
    {posts?.map((post) => <Pressable key={post.id} onPress={() => router.push(`/community/${post.id}`)} accessibilityRole="button" style={st.post}>
      <Text style={st.title}>{post.title}</Text>
      <Text style={st.body} numberOfLines={2}>{post.body}</Text>
      <Text style={st.meta}>{post.author} · {timeAgo(post.createdAt)} · {post.helpfulCount} found it helpful{post.triedIt?.wouldRebuy ? ` · Would buy again: ${post.triedIt.wouldRebuy}` : ''}</Text>
    </Pressable>)}
    <Pressable onPress={() => router.push({ pathname: '/community/new', params: { productId, productLabel } })} accessibilityRole="button" style={st.share}>
      <Feather name="edit-3" size={15} color={C.primary}/><Text style={st.shareText}>Share your experience</Text>
    </Pressable>
  </View>;
}

const st = StyleSheet.create({
  section: { marginTop: 24, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 18 },
  heading: { fontFamily: 'Manrope_700Bold', fontSize: 18, color: C.foreground },
  note: { fontFamily: 'Inter_400Regular', fontSize: 12, color: C.mutedForeground, marginTop: 4 },
  empty: { fontFamily: 'Inter_400Regular', fontSize: 13, color: C.mutedForeground, marginTop: 12 },
  post: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 16, padding: 12, marginTop: 10 },
  title: { fontFamily: 'Inter_600SemiBold', fontSize: 14, color: C.foreground },
  body: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19, color: C.foreground, marginTop: 3 },
  meta: { fontFamily: 'Inter_400Regular', fontSize: 11, color: C.mutedForeground, marginTop: 6 },
  share: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', borderWidth: 1, borderColor: C.primary, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 9, marginTop: 14 },
  shareText: { fontFamily: 'Inter_600SemiBold', fontSize: 13, color: C.primary },
});
