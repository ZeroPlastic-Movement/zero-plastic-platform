import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button, Card, Chip, Empty, ErrorState, GemIcon, H, Icon, LinkText, ListSkeleton, Row, Screen, SectionLabel, Txt } from '@/components/ui';
import { claimTag } from '@/components/ClaimTag';
import { shortDate } from '@/lib/format';
import { withoutClub } from '@/lib/club';
import { useSession } from '@/lib/session';
import { colors, radius, space } from '@/lib/theme';
import type { Gems } from '@/lib/types';
import { useApi } from '@/lib/useApi';

type Filter = 'ALL' | 'WAITING' | 'APPROVED' | 'REJECTED';

// Gems tab (Journey 7, Kindness Quest): totals, submit a claim, every claim by status.
export default function GemsHome() {
  const { club } = useSession();
  const [filter, setFilter] = useState<Filter>('ALL');
  const gems = useApi<Gems>('/gems');
  const suspended = club?.state === 'SUSPENDED';
  const noClub = withoutClub(club);
  const claims = (gems.data?.claims ?? []).filter((c) => filter === 'ALL' || c.status === filter);

  return (
    <Screen onRefresh={gems.refresh} refreshing={gems.refreshing}>
      <Row style={{ justifyContent: 'space-between', paddingVertical: space(4) }}>
        <H v="headingLg">Gems</H>
        <LinkText label="Ways to earn" onPress={() => router.push('/gem-table')} />
      </Row>
      {gems.loading ? (
        <ListSkeleton rows={4} />
      ) : gems.error ? (
        <ErrorState message={gems.error.message} onRetry={gems.reload} />
      ) : (
        <>
          <Card style={{ backgroundColor: colors.brandDark }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt v="labelCard" color={colors.primary}>
                TOTAL GEMS
              </Txt>
              <GemIcon size={24} color={colors.primary} />
            </Row>
            <Txt v="displayMd" color={colors.white} style={{ marginTop: space(2) }}>
              {gems.data!.totalGems}
            </Txt>
            <Row gap={4} style={{ marginTop: space(2) }}>
              <Txt v="bodySm" color={colors.white}>
                {gems.data!.spendableGems} to spend
              </Txt>
              <Txt v="bodySm" color={colors.white}>
                {gems.data!.inReview} in review
              </Txt>
            </Row>
            <Pressable onPress={() => router.push('/rewards')} accessibilityRole="button" style={{ marginTop: space(4) }}>
              <Row gap={1}>
                <Txt v="bodyMdStrong" color={colors.primary}>
                  Spend gems on rewards
                </Txt>
                <Icon name="chevron-right" size={16} color={colors.primary} />
              </Row>
            </Pressable>
          </Card>
          <Button label="Submit a claim" icon={<Icon name="plus" size={18} />} style={{ marginTop: space(4) }} disabled={suspended || noClub} onPress={() => router.push('/claim/new')} />
          {suspended && (
            <Txt v="bodySm" color={colors.error} style={{ marginTop: space(2) }}>
              Your account is suspended, so you can’t claim gems right now.
            </Txt>
          )}

          {noClub && (
            <View style={{ marginTop: space(2) }}>
              <Txt v="bodySm">A club’s leaders check each claim, so you need a club to send one.</Txt>
              <LinkText label="Join a club" onPress={() => router.push('/change-club')} />
            </View>
          )}

          <SectionLabel>Your claims</SectionLabel>
          {(gems.data!.claims.length ?? 0) > 0 && (
            <Row gap={2} style={{ flexWrap: 'wrap', marginBottom: space(3) }}>
              {(['ALL', 'WAITING', 'APPROVED', 'REJECTED'] as Filter[]).map((f) => (
                <Chip key={f} label={f === 'ALL' ? 'All' : f[0] + f.slice(1).toLowerCase()} selected={filter === f} onPress={() => setFilter(f)} />
              ))}
            </Row>
          )}
          {gems.data!.claims.length === 0 ? (
            <Empty icon="heart" title="No claims yet" body="Did something kind for the planet? Submit a claim and your leader can give you gems for it." />
          ) : claims.length === 0 ? (
            <Empty icon="filter" title="No claims here" />
          ) : (
            <View style={{ gap: space(3) }}>
              {claims.map((c) => (
                <Pressable
                  key={c.id}
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/claim/[id]', params: { id: c.id } })}
                  style={({ pressed }) => ({ flexDirection: 'row', gap: space(3), alignItems: 'center', padding: space(3), borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, opacity: pressed ? 0.8 : 1 })}
                >
                  {c.photoUrls[0] ? (
                    <Image source={{ uri: c.photoUrls[0] }} style={{ width: 56, height: 56, borderRadius: radius.md, backgroundColor: colors.card }} />
                  ) : (
                    <View style={{ width: 56, height: 56, borderRadius: radius.md, backgroundColor: colors.card }} />
                  )}
                  <View style={{ flex: 1, gap: 4 }}>
                    <Txt v="bodyLgStrong" color={colors.contrast} lines={2}>
                      {c.title}
                    </Txt>
                    <Txt v="bodySm" color={colors.mutedForeground}>
                      {shortDate(c.happenedOn)}
                    </Txt>
                  </View>
                  {claimTag(c)}
                </Pressable>
              ))}
            </View>
          )}
        </>
      )}
    </Screen>
  );
}
