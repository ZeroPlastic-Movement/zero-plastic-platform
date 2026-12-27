import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { FeedIntro } from '@/components/FeedIntro';
import { FeedNews } from '@/components/FeedNews';
import { PersonPhoto } from '@/components/PersonPhoto';
import { Button, ErrorState, H, Icon, ListSkeleton, Row, Screen, Tag, Txt, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { dayDate, num, shortDate } from '@/lib/format';
import { useSession } from '@/lib/session';
import { secure } from '@/lib/storage';
import { colors, radius, space } from '@/lib/theme';
import type { Feed as FeedData, FeedGroup } from '@/lib/types';
import { useApi } from '@/lib/useApi';

type Person = FeedData['people'][number];
type Extra = Pick<FeedData, 'groups' | 'people' | 'nextOffset'>;

const openPerson = (id: string) => router.push({ pathname: '/person/[id]', params: { id } });
/** This year's projects need no year. */
const when = (iso: string) => (new Date(iso).getFullYear() === new Date().getFullYear() ? dayDate(iso) : shortDate(iso));

// The first time, each Volunteer agrees to the terms before the Feed opens.
export default function FeedTab() {
  const { me } = useSession();
  const key = me ? `feed.agreed.${me.id}` : null;
  const [agreed, setAgreed] = useState<boolean | null>(null);

  useEffect(() => {
    if (!key) return;
    let on = true;
    secure
      .get(key)
      .then((v) => on && setAgreed(v === '1'))
      .catch(() => on && setAgreed(false));
    return () => {
      on = false;
    };
  }, [key]);

  if (agreed === null)
    return (
      <Screen>
        <ListSkeleton rows={4} h={150} />
      </Screen>
    );
  if (!agreed)
    return (
      <FeedIntro
        onAgree={() => {
          setAgreed(true);
          if (key) void secure.set(key, '1').catch(() => undefined);
        }}
      />
    );
  return <Feed />;
}

// Feed tab: news, then the Volunteers you've met at projects, newest project first.
function Feed() {
  const toast = useToast();
  const feed = useApi<FeedData>('/users/me/feed');
  // Pages after the first. Kept when the screen comes back into view, so your place in the list stays.
  const [extra, setExtra] = useState<Extra | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const refresh = () => {
    setExtra(null);
    void feed.refresh();
  };

  if (feed.loading)
    return (
      <Screen>
        <ListSkeleton rows={4} h={150} />
      </Screen>
    );
  if (!feed.data)
    return (
      <Screen>
        <ErrorState message={feed.error?.message ?? 'Please try again.'} onRetry={feed.reload} />
      </Screen>
    );

  const d = feed.data;
  const first = new Set(d.people.map((p) => p.id));
  const people = [...d.people, ...(extra?.people ?? []).filter((p) => !first.has(p.id))];
  const groups = new Map<string, FeedGroup>([...(extra?.groups ?? []), ...d.groups].map((g) => [g.key, g]));
  const sections: { group: FeedGroup; people: Person[] }[] = [];
  for (const p of people) {
    const found = sections.find((x) => x.group.key === p.group);
    if (found) found.people.push(p);
    else sections.push({ group: groups.get(p.group)!, people: [p] });
  }
  const nextOffset = extra ? extra.nextOffset : d.nextOffset;

  async function more() {
    if (nextOffset === null) return;
    setLoadingMore(true);
    try {
      const page = await api<FeedData>('/users/me/feed', { query: { offset: nextOffset } });
      setExtra((e) => {
        const seen = new Set((e?.people ?? []).map((p) => p.id));
        return { people: [...(e?.people ?? []), ...page.people.filter((p) => !seen.has(p.id))], groups: [...(e?.groups ?? []), ...page.groups], nextOffset: page.nextOffset };
      });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <Screen onRefresh={refresh} refreshing={feed.refreshing}>
      <Row gap={3} center={false} style={{ paddingTop: space(6), paddingBottom: space(4) }}>
        <View style={{ flex: 1 }}>
          <H v="headingLg">Your known network</H>
          <Txt style={{ marginTop: space(1) }}>
            {d.total === 0 ? 'You haven’t met anyone here yet' : `${num(d.total)} ${d.total === 1 ? 'Volunteer' : 'Volunteers'} you’ve met at projects`}
          </Txt>
        </View>
        {d.total > 0 && (
          <Pressable accessibilityRole="button" accessibilityLabel="Search your network" onPress={() => router.push('/feed-search')} style={s.search}>
            <Icon name="search" size={20} />
          </Pressable>
        )}
      </Row>

      {d.news ? <FeedNews news={d.news} onDone={(id) => feed.setData((x) => markDone(x, id))} /> : null}

      {d.total === 0 ? <NobodyYet /> : null}

      {sections.map(({ group, people: list }) => (
        <View key={group.key} style={{ marginTop: space(6) }}>
          <Row gap={3} center={false} style={{ marginBottom: space(3) }}>
            <View style={{ flex: 1 }}>
              <H v="headingSm">{group.title}</H>
              <Txt v="bodySm" style={{ marginTop: space(1) }}>
                {group.date ? `${when(group.date)} · ` : ''}
                {num(group.people)} {group.people === 1 ? 'Volunteer' : 'Volunteers'}
              </Txt>
            </View>
            {group.isNew ? <Tag label="New" /> : null}
          </Row>
          <View style={s.grid}>
            {list.map((p) => (
              <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`${p.name}, ${p.level}, ${num(Math.floor(p.marks))} marks`} onPress={() => openPerson(p.id)} style={({ pressed }) => [s.person, pressed && { opacity: 0.8 }]}>
                <PersonPhoto uri={p.imageUrl} name={p.name} verified={p.verified} style={s.photo} />
                <Txt v="bodyLgStrong" color={colors.contrast} lines={2} style={{ marginTop: space(2) }}>
                  {p.name}
                </Txt>
                <Txt v="bodySm" style={{ marginTop: 2 }}>
                  {p.level} · {num(Math.floor(p.marks))} marks
                </Txt>
                {p.committeeWithYou ? (
                  <View style={{ marginTop: space(2) }}>
                    <Tag label="On the committee with you" tone="info" />
                  </View>
                ) : null}
              </Pressable>
            ))}
          </View>
        </View>
      ))}

      {nextOffset !== null ? <Button kind="outline" label="Show more" loading={loadingMore} onPress={more} style={{ marginTop: space(6) }} /> : null}
    </Screen>
  );
}

function markDone(d: FeedData | null, id: string): FeedData | null {
  if (!d?.news) return d;
  return { ...d, news: { ...d.news, items: d.news.items.map((i) => (i.id === id && i.action ? { ...i, action: { ...i.action, done: true } } : i)) } };
}

/** Before the first project: how people get here. */
function NobodyYet() {
  return (
    <View style={{ marginTop: space(6) }}>
      <View style={s.tiles} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {Array.from({ length: 6 }, (_, i) => (
          <View key={i} style={[s.tile, i === 4 && { backgroundColor: colors.primary }]}>
            <Icon name={i === 4 ? 'map-pin' : 'user'} size={32} color={i === 4 ? colors.primaryForeground : colors.border} />
          </View>
        ))}
      </View>
      <H v="headingLg" style={{ marginTop: space(6) }}>
        Check in to a project to meet people
      </H>
      <Txt v="bodyLg" style={{ marginTop: space(2), marginBottom: space(5) }}>
        Everyone who checks in to the same project shows here right away, with their photo and name.
      </Txt>
      <Button label="Find a project" icon={<Icon name="briefcase" size={18} />} onPress={() => router.push('/projects')} />
    </View>
  );
}

const s = StyleSheet.create({
  search: { width: 48, height: 48, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space(5) },
  person: { width: '48%' },
  photo: { width: '100%', aspectRatio: 1, borderRadius: radius.lg },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space(3) },
  tile: { width: '31%', aspectRatio: 1, borderRadius: radius.lg, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
});
