import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { Avatar, Banner, Button, Card, Empty, ErrorState, H, Icon, ListRow, ListSkeleton, Row, Screen, SectionLabel, Sheet, Tag, TopBar, Txt } from '@/components/ui';
import { CLUB_TYPE } from '@/lib/club';
import { num } from '@/lib/format';
import { useSession } from '@/lib/session';
import { colors, radius, space } from '@/lib/theme';
import type { ClubDetails } from '@/lib/types';
import { useApi } from '@/lib/useApi';

type Leader = ClubDetails['leaders'][number];
type Board = { top: { rank: number; name: string; imageUrl: string | null; verified?: boolean; value: number; isMe: boolean }[]; me: { rank: number; value: number } | null };

// My club (Journey 8), opened from Home: club info, stats and leaders to contact. Nothing about the Volunteer.
export default function Club() {
  const { club } = useSession();
  const { data: c, error, loading, reload, refresh, refreshing } = useApi<ClubDetails>(club && !club.current ? null : '/clubs/me');
  const boards = useApi<{ year: number; chapter: Board | null }>('/users/me/leaderboards');
  const [leader, setLeader] = useState<Leader | null>(null);

  if (loading)
    return (
      <Screen>
        <TopBar title="My club" />
        <ListSkeleton rows={4} h={120} />
      </Screen>
    );
  if (club && !club.current)
    return (
      <Screen>
        <TopBar title="My club" />
        <Empty
          icon="users"
          title={club.schoolRequest ? `Waiting for ${club.schoolRequest.name}` : 'You’re not in a club'}
          body={club.schoolRequest ? 'We’ll tell you when your school has its club. You can join any project meanwhile.' : 'You can join any project. Join a club to meet its leaders and Volunteers.'}
          action={<Button label="Join a club" onPress={() => router.push('/change-club')} />}
        />
      </Screen>
    );
  if (error || !c)
    return (
      <Screen>
        <TopBar title="My club" />
        <ErrorState message={error?.message ?? 'Club not found'} onRetry={reload} />
      </Screen>
    );

  return (
    <Screen onRefresh={refresh} refreshing={refreshing} padded={false}>
      <View style={{ paddingHorizontal: space(4) }}>
        <TopBar title="My club" />
      </View>
      {c.coverUrl ? (
        <Image source={{ uri: c.coverUrl }} style={{ height: 160, width: '100%' }} contentFit="cover" />
      ) : (
        <View style={{ height: 120, backgroundColor: colors.brandDark }} />
      )}
      <View style={{ paddingHorizontal: space(4), marginTop: -40 }}>
        <View style={{ width: 80, height: 80, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          {c.logoUrl ? <Image source={{ uri: c.logoUrl }} style={{ width: 80, height: 80 }} /> : <Icon name={CLUB_TYPE[c.type].icon} size={32} />}
        </View>
        <H v="headingLg" style={{ marginTop: space(3) }}>
          {c.name}
        </H>
        <Row gap={2} style={{ marginTop: space(2) }}>
          <Tag label={CLUB_TYPE[c.type].label} tone="navy" />
          <Tag label={c.district.name} tone="outline" />
        </Row>
        {c.about ? <Txt style={{ marginTop: space(4) }}>{c.about}</Txt> : null}

        <Row gap={3} style={{ marginTop: space(5) }}>
          <Card style={{ flex: 1 }}>
            <Txt v="labelCard" color={colors.contrast}>
              VOLUNTEERS
            </Txt>
            <Txt v="headingLg" color={colors.contrast} style={{ marginTop: space(2) }}>
              {num(c.stats.volunteers)}
            </Txt>
          </Card>
          <Card style={{ flex: 1 }}>
            <Txt v="labelCard" color={colors.contrast}>
              PROJECTS
            </Txt>
            <Txt v="headingLg" color={colors.contrast} style={{ marginTop: space(2) }}>
              {num(c.stats.projects)}
            </Txt>
          </Card>
        </Row>
        {c.stats.projects === 0 && (
          <View style={{ marginTop: space(3) }}>
            <Banner tone="info" title="This club hasn’t run a project yet" body="Its first projects will show in the Projects tab. Until then you can join other clubs’ projects." />
          </View>
        )}

        <SectionLabel>Leaders</SectionLabel>
        {c.leaders.length === 0 ? (
          <Txt color={colors.mutedForeground}>No leaders listed yet.</Txt>
        ) : (
          c.leaders.map((l, i) => (
            <ListRow key={i} title={l.name} subtitle={l.title ?? 'Leader'} onPress={() => setLeader(l)} right={<Icon name="message-circle" size={20} />} />
          ))
        )}

        {boards.data?.chapter && boards.data.chapter.top.length > 0 && (
          <>
            <SectionLabel>Top Volunteers {boards.data.year}</SectionLabel>
            {boards.data.chapter.top.slice(0, 5).map((t) => (
              <Row key={t.rank} gap={3} style={{ paddingVertical: space(2) }}>
                <Txt v="bodyLgStrong" color={colors.contrast} style={{ width: 24 }}>
                  {t.rank}
                </Txt>
                <Avatar uri={t.imageUrl} verified={t.verified} name={t.name} size={36} />
                <Txt v={t.isMe ? 'bodyLgStrong' : 'bodyLg'} color={colors.contrast} style={{ flex: 1 }} lines={2}>
                  {t.isMe ? `${t.name} (you)` : t.name}
                </Txt>
                <Txt v="bodyMdStrong" color={colors.contrast}>
                  {num(t.value)} pts
                </Txt>
              </Row>
            ))}
          </>
        )}
        <ListRow icon="bar-chart-2" title="Leaderboards" subtitle="Top Volunteers across the movement, gems and good deeds" onPress={() => router.push('/leaderboards')} />
        {c.contactEmail || c.contactPhone ? (
          <>
            <SectionLabel>Contact the club</SectionLabel>
            {c.contactEmail ? <ListRow icon="mail" title={c.contactEmail} onPress={() => Linking.openURL(`mailto:${c.contactEmail}`)} /> : null}
            {c.contactPhone ? <ListRow icon="phone" title={c.contactPhone} onPress={() => Linking.openURL(`tel:${c.contactPhone}`)} /> : null}
          </>
        ) : null}
        <View style={{ height: space(8) }} />
      </View>

      <Sheet visible={!!leader} onClose={() => setLeader(null)} title={leader?.name}>
        <Txt color={colors.mutedForeground} style={{ marginBottom: space(5) }}>
          {leader?.title ?? 'Leader'} · {c.name}
        </Txt>
        <View style={{ gap: space(3) }}>
          <Button kind="outline" label="Email" icon={<Icon name="mail" size={18} />} disabled={!leader?.email} onPress={() => leader?.email && Linking.openURL(`mailto:${leader.email}`)} />
          <Button label="Call" icon={<Icon name="phone" size={18} />} disabled={!leader?.phone} onPress={() => leader?.phone && Linking.openURL(`tel:${leader.phone}`)} />
        </View>
      </Sheet>
    </Screen>
  );
}
