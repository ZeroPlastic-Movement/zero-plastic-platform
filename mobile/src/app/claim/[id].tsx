import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { Banner, BottomBar, Button, ErrorState, H, ListSkeleton, Meta, Row, Screen, TopBar, Txt } from '@/components/ui';
import { claimTag } from '@/components/ClaimTag';
import { shortDate } from '@/lib/format';
import { colors, radius, space } from '@/lib/theme';
import type { GemClaim } from '@/lib/types';
import { useApi } from '@/lib/useApi';

// Gems 2 to 5: a claim, read only. Rejected claims can be resubmitted only for some reasons.
export default function ClaimView() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: c, error, loading, reload } = useApi<GemClaim>(`/gems/claims/${id}`);
  const canResubmit = c?.status === 'REJECTED' && c.canResubmit && !c.resubmittedAsId;
  return (
    <Screen
      footer={
        canResubmit ? (
          <BottomBar>
            <Button label="Resubmit" onPress={() => router.replace({ pathname: '/claim/new', params: { resubmit: c!.id } })} />
          </BottomBar>
        ) : null
      }
    >
      <TopBar title="Claim" />
      {loading ? (
        <ListSkeleton rows={3} />
      ) : error || !c ? (
        <ErrorState message={error?.message ?? 'Not found'} onRetry={reload} />
      ) : (
        <View style={{ gap: space(3) }}>
          <Row style={{ justifyContent: 'space-between' }}>{claimTag(c)}</Row>
          <H v="headingLg">{c.title}</H>
          {c.activity ? <Txt color={colors.mutedForeground}>{c.activity.name}</Txt> : null}
          <Row gap={5} style={{ flexWrap: 'wrap' }}>
            <Meta icon="calendar" label={shortDate(c.happenedOn)} />
            {c.locationName ? <Meta icon="map-pin" label={c.locationName} /> : null}
          </Row>
          {c.status === 'APPROVED' && <Banner tone="success" title={`${c.clubId ? 'Your leader' : 'Our team'} gave you ${c.gems ?? 0} gems`} />}
          {c.status === 'WAITING' && <Banner tone="warning" title={`Waiting for ${c.clubId ? 'your club’s leaders' : 'our team'}`} body="Claims can’t be edited after they’re sent." />}
          {c.status === 'REJECTED' && (
            <Banner
              tone="error"
              title={`Rejected: ${c.rejectReasonLabel ?? 'see the note'}`}
              body={[c.rejectNote, canResubmit ? 'You can fix it and send it again.' : c.resubmittedAsId ? 'You already sent it again.' : 'This claim can’t be sent again.'].filter(Boolean).join('\n\n')}
            />
          )}
          <Txt v="bodyMd">{c.description}</Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
            {c.photoUrls.map((u) => (
              <Image key={u} source={{ uri: u }} style={{ width: 200, height: 200, borderRadius: radius.lg, backgroundColor: colors.card }} contentFit="cover" />
            ))}
          </ScrollView>
          <Txt v="bodySm" color={colors.mutedForeground}>
            Sent {shortDate(c.createdAt)}
          </Txt>
        </View>
      )}
    </Screen>
  );
}
