import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import colors from '../constants/colors';
import { COMMUNITY_CONTACT_EMAIL } from '../constants/community';
import { Button, Header, Page } from './LivScreens';
import { searchCatalog, siteUrl, type CatalogProduct } from '../lib/catalog';
import {
  KIND_LABELS, REPORT_LABELS, addComment, blockMember, createPost, deleteComment, deleteCommunityAccount, deletePost, getInfo, getModerationQueue,
  getPost, joinCommunity, listPosts, moderate, report, timeAgo, toggleHelpful, updateBrandAffiliation, useCommunityMember,
  type Comment, type CommunityInfo, type ModerationItem, type Post,
} from '../lib/community';

const C = colors.light;

function useInfo() {
  const [info, setInfo] = useState<CommunityInfo | null>(null);
  useEffect(() => { getInfo().then(setInfo).catch(() => {}); }, []);
  return info;
}

const spaceName = (info: CommunityInfo | null, slug: string) => info?.spaces.find((space) => space.slug === slug)?.name ?? slug;

// ---------- Shared pieces ----------

export function PostCard({ post, info, onPress }: { post: Post; info: CommunityInfo | null; onPress: () => void }) {
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${post.title}, by ${post.author}`} style={({ pressed }) => [st.card, pressed && { opacity: 0.92 }]}>
    <Text style={st.cardMeta}>{spaceName(info, post.space)}  ·  {KIND_LABELS[post.kind]}</Text>
    <Text style={st.cardTitle}>{post.title}</Text>
    <Text style={st.cardBody} numberOfLines={3}>{post.body}</Text>
    {!!post.productLabel && <View style={st.productChip}><Feather name="box" size={12} color={C.primary}/><Text style={st.productChipText} numberOfLines={1}>{post.productLabel}</Text></View>}
    {post.triedIt && <TriedItRow triedIt={post.triedIt}/>}
    {!!post.brandDisclosure && <Text style={st.disclosure}>Brand tie: {post.brandDisclosure}</Text>}
    {post.status === 'pending' && <Text style={st.pending}>Waiting for a moderator. Only you can see this for now.</Text>}
    <View style={st.cardFooter}>
      <Text style={st.author}>{post.author} · {timeAgo(post.createdAt)}</Text>
      <View style={st.counts}>
        <Feather name="thumbs-up" size={13} color={post.votedHelpful ? C.primary : C.mutedForeground}/><Text style={st.count}>{post.helpfulCount}</Text>
        <Feather name="message-circle" size={13} color={C.mutedForeground}/><Text style={st.count}>{post.commentCount}</Text>
      </View>
    </View>
  </Pressable>;
}

function TriedItRow({ triedIt }: { triedIt: NonNullable<Post['triedIt']> }) {
  const parts = [triedIt.skinType && `Skin: ${triedIt.skinType}`, triedIt.usedFor && `Used ${triedIt.usedFor.toLowerCase()}`, triedIt.wouldRebuy && `Would buy again: ${triedIt.wouldRebuy}`].filter(Boolean) as string[];
  if (!parts.length) return null;
  return <View style={st.triedRow}>{parts.map((part) => <View key={part} style={st.triedChip}><Text style={st.triedChipText}>{part}</Text></View>)}</View>;
}

function Choice({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: active }} style={[st.choice, active && st.choiceActive]}>
    <Text style={[st.choiceText, active && st.choiceTextActive]}>{label}</Text>
  </Pressable>;
}

// ---------- Feed ----------

export function CommunityHome() {
  const router = useRouter();
  const info = useInfo();
  const { member } = useCommunityMember();
  const [space, setSpace] = useState('');
  const [sort, setSort] = useState<'top' | 'new'>('top');
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async (offset = 0) => {
    setError('');
    try {
      const result = await listPosts({ space: space || undefined, sort, offset });
      setPosts((current) => (offset ? [...(current ?? []), ...result.posts] : result.posts));
      setNextOffset(result.nextOffset);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Posts couldn’t load.'); }
  }, [space, sort]);

  // Reload whenever the tab is shown, so new posts appear after writing one.
  useFocusEffect(useCallback(() => { void load(0); }, [load]));

  return <Page>
    <Header title="Community"/>
    <Text style={st.title}>Real experiences, shared.</Text>
    <Text style={st.intro}>Ask questions and share what’s worked for you. Everything here is personal experience, not medical advice.</Text>

    {member === undefined ? <ActivityIndicator color={C.primary} style={{ marginVertical: 12 }}/>
      : member === null ? <View style={st.joinCard}>
        <Text style={st.joinTitle}>Join to post, comment, and mark answers Helpful</Text>
        <Text style={st.joinCopy}>Anyone can read. Joining takes a username, no email.</Text>
        <Button title="Join Liv Community" icon="user-plus" onPress={() => router.push('/community/join')}/>
      </View>
      : <View style={st.memberRow}>
        <Text style={st.memberText}>Posting as <Text style={st.memberName}>{member.username}</Text></Text>
        <Pressable onPress={() => router.push('/community/account')} hitSlop={8}><Text style={st.link}>Account</Text></Pressable>
        {(member.role === 'moderator' || member.role === 'admin') && <Pressable onPress={() => router.push('/community/moderate')} hitSlop={8}><Text style={st.link}>Review queue</Text></Pressable>}
      </View>}
    {member && <Button title="Start a post" icon="edit-3" onPress={() => router.push('/community/new')}/>}

    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.chipRow}>
      <Choice label="All" active={!space} onPress={() => setSpace('')}/>
      {(info?.spaces ?? []).map((item) => <Choice key={item.slug} label={item.name} active={space === item.slug} onPress={() => setSpace(item.slug)}/>)}
    </ScrollView>
    <View style={st.sortRow}>
      <Choice label="Top" active={sort === 'top'} onPress={() => setSort('top')}/>
      <Choice label="New" active={sort === 'new'} onPress={() => setSort('new')}/>
    </View>
    {!!space && info && <Text style={st.spaceDescription}>{info.spaces.find((item) => item.slug === space)?.description}</Text>}

    {!!error && <Pressable onPress={() => void load(0)}><Text style={st.error}>{error} Try again</Text></Pressable>}
    {posts === null && !error && <ActivityIndicator color={C.primary} style={{ marginTop: 24 }}/>}
    {posts?.length === 0 && <View style={st.empty}>
      <Text style={st.emptyTitle}>No posts here yet</Text>
      <Text style={st.emptyCopy}>{member ? 'Start the first conversation.' : 'Join to start the first conversation.'}</Text>
    </View>}
    {posts?.map((post) => <PostCard key={post.id} post={post} info={info} onPress={() => router.push(`/community/${post.id}`)}/>)}
    {nextOffset !== null && <Button title="Show more" secondary onPress={() => void load(nextOffset)}/>}
  </Page>;
}

// ---------- Join ----------

export function JoinScreen() {
  const router = useRouter();
  const info = useInfo();
  const [username, setUsername] = useState('');
  const [brandAffiliation, setBrandAffiliation] = useState('');
  const [age, setAge] = useState(false);
  const [rules, setRules] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setBusy(true); setError('');
    try {
      await joinCommunity({ username, brandAffiliation, confirmedAdult: age, acceptedRules: rules });
      router.back();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Joining didn’t work. Please try again.'); }
    finally { setBusy(false); }
  };

  return <Page>
    <Header title="Join Liv Community" back/>
    <Text style={st.label}>Choose a username</Text>
    <TextInput value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} maxLength={24} placeholder="For example, clean.swapper" placeholderTextColor={C.mutedForeground} style={st.input} accessibilityLabel="Username"/>
    <Text style={st.hint}>3 to 24 letters, numbers, periods, or underscores. Use a username that doesn’t identify you if you’d rather stay private.</Text>

    <Text style={st.label}>Any ties to brands? (optional)</Text>
    <TextInput value={brandAffiliation} onChangeText={setBrandAffiliation} maxLength={120} placeholder="For example, I work at a skincare brand" placeholderTextColor={C.mutedForeground} style={st.input} accessibilityLabel="Brand ties"/>
    <Text style={st.hint}>If you work for, are paid by, or get free products from a brand, it’s shown on your posts.</Text>

    <Text style={st.label}>Community rules</Text>
    {(info?.rules ?? []).map((rule) => <View key={rule} style={st.ruleRow}><View style={st.ruleDot}/><Text style={st.ruleText}>{rule}</Text></View>)}

    <View style={st.switchRow}><Switch value={age} onValueChange={setAge} accessibilityLabel="I’m 18 or older"/><Text style={st.switchText}>I’m 18 or older</Text></View>
    <View style={st.switchRow}><Switch value={rules} onValueChange={setRules} accessibilityLabel="I agree to the community rules"/><Text style={st.switchText}>I agree to the community rules</Text></View>

    {!!error && <Text style={st.error}>{error}</Text>}
    <Button title={busy ? 'Joining…' : 'Join'} icon="check" onPress={() => { if (!busy) void submit(); }}/>
    <Text style={st.footnote}>Your account lives on this phone. If you delete the app, you won’t be able to sign back in to it.</Text>
  </Page>;
}

// ---------- Compose ----------

export function ComposeScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ productId?: string; productLabel?: string }>();
  const info = useInfo();
  const { member } = useCommunityMember();
  const [space, setSpace] = useState('');
  const [kind, setKind] = useState<Post['kind']>(params.productId ? 'tried_it' : 'discussion');
  const [product, setProduct] = useState<{ id: string; label: string } | null>(params.productId ? { id: String(params.productId), label: String(params.productLabel ?? 'Linked product') } : null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CatalogProduct[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [triedIt, setTriedIt] = useState<{ skinType: string | null; usedFor: string | null; wouldRebuy: string | null }>({ skinType: null, usedFor: null, wouldRebuy: null });
  const [disclosure, setDisclosure] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (query.trim().length < 2) { setResults([]); return; }
    const timer = setTimeout(() => { searchCatalog(query.trim()).then((result) => setResults(result.products.slice(0, 5))).catch(() => setResults([])); }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  if (member === null) return <Page><Header title="New post" back/><Text style={st.intro}>Join Liv Community to post.</Text><Button title="Join Liv Community" onPress={() => router.replace('/community/join')}/></Page>;

  const submit = async () => {
    setBusy(true); setError('');
    try {
      const result = await createPost({ space, kind, title, body, productId: product?.id ?? null, triedIt: kind === 'tried_it' ? triedIt : null, brandDisclosure: disclosure });
      if (result.notice) Alert.alert('Sent for review', result.notice);
      router.replace(`/community/${result.post.id}`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Posting didn’t work. Please try again.'); }
    finally { setBusy(false); }
  };

  return <Page>
    <Header title="New post" back/>
    <Text style={st.label}>Space</Text>
    <View style={st.wrap}>{(info?.spaces ?? []).map((item) => <Choice key={item.slug} label={item.name} active={space === item.slug} onPress={() => setSpace(item.slug)}/>)}</View>

    <Text style={st.label}>What kind of post?</Text>
    <View style={st.wrap}>{(['discussion', 'question', 'tried_it'] as const).map((value) => <Choice key={value} label={KIND_LABELS[value]} active={kind === value} onPress={() => setKind(value)}/>)}</View>

    <Text style={st.label}>{kind === 'tried_it' ? 'Which product did you try?' : 'Link a product (optional)'}</Text>
    {product ? <View style={st.productPicked}>
      <Feather name="box" size={14} color={C.primary}/><Text style={st.productPickedText} numberOfLines={2}>{product.label}</Text>
      <Pressable onPress={() => setProduct(null)} hitSlop={8} accessibilityLabel="Remove linked product"><Feather name="x" size={16} color={C.mutedForeground}/></Pressable>
    </View> : <>
      <TextInput value={query} onChangeText={setQuery} placeholder="Search Liv’s catalog" placeholderTextColor={C.mutedForeground} style={st.input} accessibilityLabel="Search for a product"/>
      {results.map((item) => <Pressable key={item.id} onPress={() => { setProduct({ id: item.id, label: `${item.brand} ${item.name}` }); setQuery(''); setResults([]); }} style={st.result}>
        <Text style={st.resultBrand}>{item.brand}</Text><Text style={st.resultName}>{item.name}</Text>
      </Pressable>)}
    </>}

    {kind === 'tried_it' && info && <>
      <Text style={st.label}>Your skin type</Text>
      <View style={st.wrap}>{info.triedItOptions.skinType.map((value) => <Choice key={value} label={value} active={triedIt.skinType === value} onPress={() => setTriedIt({ ...triedIt, skinType: value })}/>)}</View>
      <Text style={st.label}>How long have you used it?</Text>
      <View style={st.wrap}>{info.triedItOptions.usedFor.map((value) => <Choice key={value} label={value} active={triedIt.usedFor === value} onPress={() => setTriedIt({ ...triedIt, usedFor: value })}/>)}</View>
      <Text style={st.label}>Would you buy it again?</Text>
      <View style={st.wrap}>{info.triedItOptions.wouldRebuy.map((value) => <Choice key={value} label={value} active={triedIt.wouldRebuy === value} onPress={() => setTriedIt({ ...triedIt, wouldRebuy: value })}/>)}</View>
    </>}

    <Text style={st.label}>Title</Text>
    <TextInput value={title} onChangeText={setTitle} maxLength={120} placeholder={kind === 'question' ? 'What do you want to ask?' : 'Sum it up in a line'} placeholderTextColor={C.mutedForeground} style={st.input} accessibilityLabel="Title"/>
    <Text style={st.label}>{kind === 'tried_it' ? 'How did it go?' : 'Details'}</Text>
    <TextInput value={body} onChangeText={setBody} maxLength={5000} multiline placeholder="Share what you noticed, in your own words." placeholderTextColor={C.mutedForeground} style={[st.input, st.multiline]} accessibilityLabel="Post text"/>

    <Text style={st.label}>Anything to disclose for this post? (optional)</Text>
    <TextInput value={disclosure} onChangeText={setDisclosure} maxLength={120} placeholder="For example, I got this free from the brand" placeholderTextColor={C.mutedForeground} style={st.input} accessibilityLabel="Disclosure"/>

    {!!error && <Text style={st.error}>{error}</Text>}
    <Button title={busy ? 'Posting…' : 'Post'} icon="send" onPress={() => { if (!busy) void submit(); }}/>
    <Text style={st.footnote}>Posts with links or contact details are reviewed by a moderator before they appear.</Text>
  </Page>;
}

// ---------- Post ----------

export function PostScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const info = useInfo();
  const { member } = useCommunityMember();
  const [data, setData] = useState<{ post: Post; comments: Comment[] } | null>(null);
  const [error, setError] = useState('');
  const [reply, setReply] = useState('');
  const [reporting, setReporting] = useState<{ type: 'post' | 'comment'; id: string } | null>(null);

  const load = useCallback(() => {
    getPost(String(id)).then(setData).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'This post couldn’t load.'));
  }, [id]);
  useEffect(load, [load]);

  if (error) return <Page><Header title="Post" back/><Text style={st.intro}>{error}</Text></Page>;
  if (!data) return <Page><Header title="Post" back/><ActivityIndicator color={C.primary} style={{ marginTop: 40 }}/></Page>;
  const { post, comments } = data;

  const run = async (action: () => Promise<unknown>, after?: () => void) => {
    try { await action(); after?.(); load(); }
    catch (caught) { Alert.alert('That didn’t work', caught instanceof Error ? caught.message : 'Please try again.'); }
  };

  const sendReply = () => run(async () => {
    const result = await addComment(post.id, reply);
    if (result.notice) Alert.alert('Sent for review', result.notice);
  }, () => setReply(''));

  const confirm = (title: string, message: string, action: () => void) => Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: title, style: 'destructive', onPress: action }]);

  return <Page>
    <Header title={spaceName(info, post.space)} back/>
    <Text style={st.cardMeta}>{KIND_LABELS[post.kind]}  ·  {post.author} · {timeAgo(post.createdAt)}</Text>
    <Text style={st.postTitle}>{post.title}</Text>
    {post.status === 'pending' && <Text style={st.pending}>Waiting for a moderator. Only you can see this for now.</Text>}
    {!!post.productLabel && <Pressable onPress={() => post.productId && router.push(`/product/${post.productId}`)} style={st.productChip}><Feather name="box" size={12} color={C.primary}/><Text style={st.productChipText}>{post.productLabel}</Text></Pressable>}
    {post.triedIt && <TriedItRow triedIt={post.triedIt}/>}
    <Text style={st.postBody}>{post.body}</Text>
    {!!post.brandDisclosure && <Text style={st.disclosure}>Brand tie: {post.brandDisclosure}</Text>}

    <View style={st.actionRow}>
      <Pressable disabled={!member || post.isMine} onPress={() => run(() => toggleHelpful('post', post.id))} accessibilityRole="button" accessibilityState={{ selected: post.votedHelpful }} style={[st.helpful, post.votedHelpful && st.helpfulOn, (!member || post.isMine) && { opacity: 0.5 }]}>
        <Feather name="thumbs-up" size={15} color={post.votedHelpful ? C.primaryForeground : C.primary}/><Text style={[st.helpfulText, post.votedHelpful && { color: C.primaryForeground }]}>Helpful · {post.helpfulCount}</Text>
      </Pressable>
      {member && !post.isMine && <Pressable onPress={() => setReporting({ type: 'post', id: post.id })} hitSlop={8}><Text style={st.link}>Report</Text></Pressable>}
      {member && !post.isMine && post.memberId && <Pressable onPress={() => confirm('Block', `You won’t see posts or comments from ${post.author}.`, () => void run(() => blockMember(post.memberId!), () => router.back()))} hitSlop={8}><Text style={st.link}>Block</Text></Pressable>}
      {post.isMine && <Pressable onPress={() => confirm('Delete', 'Delete this post? This can’t be undone.', () => void run(() => deletePost(post.id), () => router.back()))} hitSlop={8}><Text style={st.linkDanger}>Delete</Text></Pressable>}
    </View>
    {!member && <Text style={st.hint}>Join to mark posts Helpful, comment, or report.</Text>}

    {reporting && <View style={st.reportBox}>
      <Text style={st.label}>Why are you reporting this?</Text>
      {(info?.reportReasons ?? []).map((reason) => <Pressable key={reason} onPress={() => void run(async () => { const result = await report(reporting.type, reporting.id, reason); Alert.alert('Reported', result.message); }, () => setReporting(null))} style={st.reportOption}>
        <Text style={st.reportOptionText}>{REPORT_LABELS[reason] ?? reason}</Text>
      </Pressable>)}
      <Pressable onPress={() => setReporting(null)}><Text style={st.link}>Cancel</Text></Pressable>
    </View>}

    <Text style={st.commentsHeading}>{comments.length ? `${comments.length} ${comments.length === 1 ? 'comment' : 'comments'}` : 'No comments yet'}</Text>
    {comments.map((comment) => <View key={comment.id} style={st.comment}>
      <Text style={st.cardMeta}>{comment.author} · {timeAgo(comment.createdAt)}{comment.status === 'pending' ? '  ·  waiting for review' : ''}</Text>
      <Text style={st.cardBody}>{comment.body}</Text>
      <View style={st.commentActions}>
        <Pressable disabled={!member || comment.isMine} onPress={() => run(() => toggleHelpful('comment', comment.id))} hitSlop={8}>
          <Text style={[st.link, comment.votedHelpful && { fontFamily: 'Inter_700Bold' }, (!member || comment.isMine) && { opacity: 0.5 }]}>Helpful · {comment.helpfulCount}</Text>
        </Pressable>
        {member && !comment.isMine && <Pressable onPress={() => setReporting({ type: 'comment', id: comment.id })} hitSlop={8}><Text style={st.link}>Report</Text></Pressable>}
        {comment.isMine && <Pressable onPress={() => confirm('Delete', 'Delete this comment?', () => void run(() => deleteComment(comment.id)))} hitSlop={8}><Text style={st.linkDanger}>Delete</Text></Pressable>}
      </View>
    </View>)}

    {member && post.status === 'visible' && <>
      <TextInput value={reply} onChangeText={setReply} maxLength={2000} multiline placeholder="Add a comment" placeholderTextColor={C.mutedForeground} style={[st.input, { minHeight: 70 }]} accessibilityLabel="Comment"/>
      <Button title="Comment" icon="message-circle" onPress={() => { if (reply.trim()) void sendReply(); }}/>
    </>}
  </Page>;
}

// ---------- Account ----------

export function CommunityAccountScreen() {
  const router = useRouter();
  const info = useInfo();
  const { member } = useCommunityMember();
  const [affiliation, setAffiliation] = useState('');
  useEffect(() => { setAffiliation(member?.brandAffiliation ?? ''); }, [member?.brandAffiliation]);

  if (!member) return <Page><Header title="Account" back/><Text style={st.intro}>You haven’t joined Liv Community on this phone.</Text></Page>;

  return <Page>
    <Header title="Community account" back/>
    <Text style={st.title}>{member.username}</Text>
    {member.status === 'suspended' && <Text style={st.error}>Your account is suspended from posting. You can still read.</Text>}

    <Text style={st.label}>Brand ties</Text>
    <TextInput value={affiliation} onChangeText={setAffiliation} maxLength={120} placeholder="None" placeholderTextColor={C.mutedForeground} style={st.input} accessibilityLabel="Brand ties"/>
    <Button title="Save" secondary onPress={() => void updateBrandAffiliation(affiliation).then(() => Alert.alert('Saved', 'Your brand ties are updated.')).catch((caught: unknown) => Alert.alert('That didn’t work', caught instanceof Error ? caught.message : 'Please try again.'))}/>

    <Text style={st.label}>Community rules</Text>
    {(info?.rules ?? []).map((rule) => <View key={rule} style={st.ruleRow}><View style={st.ruleDot}/><Text style={st.ruleText}>{rule}</Text></View>)}
    {!!COMMUNITY_CONTACT_EMAIL && <Text style={st.hint}>Questions or concerns: {COMMUNITY_CONTACT_EMAIL}</Text>}
    <Pressable onPress={() => void Linking.openURL(siteUrl('/privacy'))} hitSlop={6}><Text style={[st.link, { marginTop: 8 }]}>Privacy policy</Text></Pressable>

    <Text style={st.label}>Delete account</Text>
    <Text style={st.hint}>Deletes your username and all your posts, comments, and Helpful votes. This can’t be undone.</Text>
    <Pressable onPress={() => Alert.alert('Delete your account?', 'Your posts, comments, and Helpful votes will be removed. This can’t be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void deleteCommunityAccount().then(() => router.back()).catch((caught: unknown) => Alert.alert('That didn’t work', caught instanceof Error ? caught.message : 'Please try again.')) },
    ])} accessibilityRole="button" style={st.dangerButton}><Text style={st.dangerText}>Delete my community account</Text></Pressable>
  </Page>;
}

// ---------- Moderation ----------

export function ModerationScreen() {
  const { member } = useCommunityMember();
  const [items, setItems] = useState<ModerationItem[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { getModerationQueue().then((result) => setItems(result.items)).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The queue couldn’t load.')); }, []);
  useEffect(load, [load]);

  if (member && member.role === 'member') return <Page><Header title="Review queue" back/><Text style={st.intro}>Moderators only.</Text></Page>;

  const act = (item: ModerationItem, action: 'approve' | 'remove' | 'suspend') => void moderate(item.targetType, item.id, action).then(load).catch((caught: unknown) => Alert.alert('That didn’t work', caught instanceof Error ? caught.message : 'Please try again.'));

  return <Page>
    <Header title="Review queue" back/>
    {!!error && <Text style={st.error}>{error}</Text>}
    {items === null && !error && <ActivityIndicator color={C.primary} style={{ marginTop: 30 }}/>}
    {items?.length === 0 && <View style={st.empty}><Text style={st.emptyTitle}>All clear</Text><Text style={st.emptyCopy}>Nothing is waiting for review.</Text></View>}
    {items?.map((item) => <View key={`${item.targetType}-${item.id}`} style={st.card}>
      <Text style={st.cardMeta}>{item.targetType === 'post' ? 'Post' : 'Comment'} by {item.author}  ·  {item.status === 'pending' ? 'held for review' : item.status === 'hidden' ? 'hidden by reports' : 'reported'}</Text>
      {!!item.title && <Text style={st.cardTitle}>{item.title}</Text>}
      <Text style={st.cardBody}>{item.body}</Text>
      {item.reports.length > 0 && <Text style={st.disclosure}>Reports: {item.reports.map((entry) => REPORT_LABELS[entry.reason] ?? entry.reason).join(', ')}</Text>}
      <View style={st.modActions}>
        <Pressable onPress={() => act(item, 'approve')} style={st.modButton}><Text style={st.modButtonText}>Approve</Text></Pressable>
        <Pressable onPress={() => act(item, 'remove')} style={st.modButton}><Text style={st.modButtonText}>Remove</Text></Pressable>
        {item.authorId && <Pressable onPress={() => Alert.alert('Suspend author?', `${item.author} won’t be able to post, comment, or vote. Their item will be removed.`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Suspend', style: 'destructive', onPress: () => act(item, 'suspend') }])} style={[st.modButton, st.modDanger]}><Text style={[st.modButtonText, { color: C.destructive }]}>Suspend author</Text></Pressable>}
      </View>
    </View>)}
  </Page>;
}

const st = StyleSheet.create({
  title: { fontFamily: 'Manrope_700Bold', fontSize: 27, letterSpacing: -0.8, color: C.foreground, marginTop: 4 },
  intro: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 21, color: C.foreground, marginTop: 6, marginBottom: 14 },
  joinCard: { backgroundColor: C.lavender, borderRadius: 20, padding: 16, gap: 8, marginBottom: 14 },
  joinTitle: { fontFamily: 'Manrope_700Bold', fontSize: 16, color: C.primary },
  joinCopy: { fontFamily: 'Inter_400Regular', fontSize: 13, color: C.foreground, marginBottom: 4 },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 10 },
  memberText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 13, color: C.mutedForeground },
  memberName: { fontFamily: 'Inter_600SemiBold', color: C.foreground },
  link: { fontFamily: 'Inter_600SemiBold', fontSize: 13, color: C.primary },
  linkDanger: { fontFamily: 'Inter_600SemiBold', fontSize: 13, color: C.destructive },
  chipRow: { gap: 8, paddingVertical: 14 },
  sortRow: { flexDirection: 'row', gap: 8, marginBottom: 6 },
  spaceDescription: { fontFamily: 'Inter_400Regular', fontSize: 12, color: C.mutedForeground, marginTop: 4 },
  choice: { borderWidth: 1, borderColor: C.border, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: C.card },
  choiceActive: { backgroundColor: C.primary, borderColor: C.primary },
  choiceText: { fontFamily: 'Inter_500Medium', fontSize: 13, color: C.foreground },
  choiceTextActive: { color: C.primaryForeground },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 20, padding: 14, marginTop: 12 },
  cardMeta: { fontFamily: 'Inter_500Medium', fontSize: 11, color: C.mutedForeground },
  cardTitle: { fontFamily: 'Manrope_700Bold', fontSize: 16, lineHeight: 21, color: C.foreground, marginTop: 6 },
  cardBody: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19, color: C.foreground, marginTop: 4 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  author: { fontFamily: 'Inter_500Medium', fontSize: 12, color: C.mutedForeground },
  counts: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  count: { fontFamily: 'Inter_500Medium', fontSize: 12, color: C.mutedForeground, marginRight: 8 },
  productChip: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: C.lavender, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 5, marginTop: 8, maxWidth: '100%' },
  productChipText: { fontFamily: 'Inter_500Medium', fontSize: 12, color: C.primary, flexShrink: 1 },
  triedRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  triedChip: { backgroundColor: '#E6EEE6', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4 },
  triedChipText: { fontFamily: 'Inter_500Medium', fontSize: 11, color: '#3F5C43' },
  disclosure: { fontFamily: 'Inter_500Medium', fontSize: 12, color: '#8A6A2E', marginTop: 8 },
  pending: { fontFamily: 'Inter_500Medium', fontSize: 12, color: '#8A6A2E', marginTop: 8 },
  empty: { alignItems: 'center', paddingVertical: 30 },
  emptyTitle: { fontFamily: 'Manrope_700Bold', fontSize: 17, color: C.foreground },
  emptyCopy: { fontFamily: 'Inter_400Regular', fontSize: 13, color: C.mutedForeground, marginTop: 4 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 13, color: C.destructive, marginVertical: 10 },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 13, color: C.foreground, marginTop: 18, marginBottom: 8 },
  input: { borderWidth: 1, borderColor: C.border, borderRadius: 14, backgroundColor: C.card, paddingHorizontal: 12, paddingVertical: 11, fontFamily: 'Inter_400Regular', fontSize: 14, color: C.foreground },
  multiline: { minHeight: 140, textAlignVertical: 'top' },
  hint: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18, color: C.mutedForeground, marginTop: 6 },
  footnote: { fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 17, color: C.mutedForeground, marginTop: 12, marginBottom: 20 },
  ruleRow: { flexDirection: 'row', gap: 10, marginBottom: 8 },
  ruleDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.sage, marginTop: 7 },
  ruleText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19, color: C.foreground },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14 },
  switchText: { fontFamily: 'Inter_500Medium', fontSize: 14, color: C.foreground },
  productPicked: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.lavender, borderRadius: 14, padding: 12 },
  productPickedText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13, color: C.primary },
  result: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border },
  resultBrand: { fontFamily: 'Inter_500Medium', fontSize: 11, color: C.mutedForeground },
  resultName: { fontFamily: 'Inter_500Medium', fontSize: 14, color: C.foreground },
  postTitle: { fontFamily: 'Manrope_700Bold', fontSize: 22, lineHeight: 28, letterSpacing: -0.4, color: C.foreground, marginTop: 6 },
  postBody: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 23, color: C.foreground, marginTop: 12 },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 16 },
  helpful: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.primary, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 },
  helpfulOn: { backgroundColor: C.primary },
  helpfulText: { fontFamily: 'Inter_600SemiBold', fontSize: 13, color: C.primary },
  reportBox: { backgroundColor: C.lavender, borderRadius: 16, padding: 14, marginTop: 14 },
  reportOption: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.lavenderBorder },
  reportOptionText: { fontFamily: 'Inter_500Medium', fontSize: 14, color: C.foreground },
  commentsHeading: { fontFamily: 'Manrope_700Bold', fontSize: 16, color: C.foreground, marginTop: 24, marginBottom: 4 },
  comment: { borderTopWidth: 1, borderTopColor: C.border, paddingVertical: 12 },
  commentActions: { flexDirection: 'row', gap: 16, marginTop: 8 },
  dangerButton: { borderWidth: 1, borderColor: C.destructive, borderRadius: 16, paddingVertical: 12, alignItems: 'center', marginTop: 10, marginBottom: 30 },
  dangerText: { fontFamily: 'Inter_600SemiBold', fontSize: 14, color: C.destructive },
  modActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  modButton: { borderWidth: 1, borderColor: C.border, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  modDanger: { borderColor: C.destructive },
  modButtonText: { fontFamily: 'Inter_600SemiBold', fontSize: 13, color: C.foreground },
});
