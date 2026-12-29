import { Image } from 'expo-image';
import { useState } from 'react';
import { View } from 'react-native';
import { Avatar, Card, Empty, ErrorState, GemIcon, ListSkeleton, Row, Screen, Segmented, TopBar, Txt } from '@/components/ui';
import { withoutClub } from '@/lib/club';
import { num, shortDate } from '@/lib/format';
import { useSession } from '@/lib/session';
import { colors, radius, space } from '@/lib/theme';
import { useApi } from '@/lib/useApi';

type Entry = { rank: number; userId: string; name: string; imageUrl: string | null; verified?: boolean; chapter: string | null; value: number; isMe: boolean };
type Board = { top: Entry[]; me: { rank: number; value: number } | null; total: number };
type Deed = { id: string; title: string; gems: number; photoUrl: string | null; happenedOn: string; chapter: string | null; volunteer: { name: string; imageUrl: string | null; isMe: boolean } };
type Boards = { year: number; chapter: (Board & { id: string; name: string }) | null; network: Board; gemEarners: Board; topGemActivities: Deed[] };
type Tab = 'POINTS' | 'CHAPTER' | 'GEMS' | 'DEEDS';

// Leaderboards: the whole movement and your chapter by this year's points, total gems (all-time),
// and the year's top good deeds (approved gem claims). Each list shows your own rank when you're not in the top.
export default function Leaderboards() {
  const { club } = useSession();
  const boards = useApi<Boards>('/users/me/leaderboards');
  const [tab, setTab] = useState<Tab>('POINTS');
  const d = boards.data;
  const board = tab === 'POINTS' ? d?.network : tab === 'CHAPTER' ? d?.chapter : tab === 'GEMS' ? d?.gemEarners : null;
  const unit = tab === 'GEMS' ? 'gems' : 'pts';

  return (
    <Screen onRefresh={boards.refresh}>
      {/* Gems are each person's all-time total; the other lists are for the year. */}
      <TopBar title={d && tab !== 'GEMS' ? `Leaderboards ${d.year}` : 'Leaderboards'} />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'POINTS', label: 'Movement' },
          ...(withoutClub(club) ? [] : [{ value: 'CHAPTER' as const, label: 'Chapter' }]),
          { value: 'GEMS', label: 'Gems' },
          { value: 'DEEDS', label: 'Good deeds' },
        ]}
      />
      <View style={{ height: space(4) }} />
      {boards.loading ? (
        <ListSkeleton rows={6} h={56} />
      ) : boards.error ? (
        <ErrorState message={boards.error.message} onRetry={boards.reload} />
      ) : tab === 'DEEDS' ? (
        d?.topGemActivities.length ? (
          <View style={{ gap: space(3) }}>
            {d.topGemActivities.map((a) => (
              <Card key={a.id} tone="white" style={{ borderWidth: 1, borderColor: colors.border }}>
                <Row gap={3}>
                  {a.photoUrl ? <Image source={{ uri: a.photoUrl }} style={{ width: 64, height: 64, borderRadius: radius.md, backgroundColor: colors.card }} /> : null}
                  <View style={{ flex: 1 }}>
                    <Txt v="bodyLgStrong" color={colors.contrast} lines={2}>
                      {a.title}
                    </Txt>
                    <Txt v="bodySm" color={colors.mutedForeground} lines={1}>
                      {a.volunteer.isMe ? 'You' : a.volunteer.name}
                      {a.chapter ? ` · ${a.chapter}` : ''} · {shortDate(a.happenedOn)}
                    </Txt>
                  </View>
                  <Row gap={1}>
                    <GemIcon size={16} />
                    <Txt v="bodyMdStrong" color={colors.contrast}>
                      {a.gems}
                    </Txt>
                  </Row>
                </Row>
              </Card>
            ))}
          </View>
        ) : (
          <Empty icon="award" title="No good deeds yet this year" body="Approved gem claims with the most gems show here." />
        )
      ) : !board || board.top.length === 0 ? (
        <Empty icon="award" title="No one on this board yet" body={tab === 'CHAPTER' && !d?.chapter ? 'Join a club to see your chapter’s board.' : 'Volunteers show here once they earn points.'} />
      ) : (
        <>
          {board.top.map((t) => (
            <Row key={t.userId} gap={3} style={{ paddingVertical: space(2), borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <Txt v="bodyLgStrong" color={t.rank <= 3 ? colors.brandDark : colors.contrast} style={{ width: 28 }}>
                {t.rank}
              </Txt>
              <Avatar uri={t.imageUrl} verified={t.verified} name={t.name} size={40} />
              <View style={{ flex: 1 }}>
                <Txt v={t.isMe ? 'bodyLgStrong' : 'bodyLg'} color={colors.contrast} lines={2}>
                  {t.isMe ? `${t.name} (you)` : t.name}
                </Txt>
                {tab !== 'CHAPTER' && t.chapter ? (
                  <Txt v="bodySm" color={colors.mutedForeground} lines={1}>
                    {t.chapter}
                  </Txt>
                ) : null}
              </View>
              <Txt v="bodyMdStrong" color={colors.contrast}>
                {num(t.value)} {unit}
              </Txt>
            </Row>
          ))}
          {board.me && !board.top.some((t) => t.isMe) ? (
            <Card style={{ marginTop: space(4) }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt v="bodyLgStrong" color={colors.contrast}>
                  Your rank: {num(board.me.rank)} of {num(board.total)}
                </Txt>
                <Txt v="bodyMdStrong" color={colors.contrast}>
                  {num(board.me.value)} {unit}
                </Txt>
              </Row>
            </Card>
          ) : null}
        </>
      )}
      <View style={{ height: space(8) }} />
    </Screen>
  );
}
