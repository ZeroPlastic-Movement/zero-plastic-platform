import { Image } from 'expo-image';
import { useState } from 'react';
import { View } from 'react-native';
import { Banner, Button, Card, Empty, ErrorState, GemIcon, ListSkeleton, Popup, Row, Screen, Segmented, Tag, TopBar, Txt, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { shortDate } from '@/lib/format';
import { colors, radius, space } from '@/lib/theme';
import { useApi } from '@/lib/useApi';

type Reward = {
  id: string;
  title: string;
  description: string | null;
  howToUse: string | null;
  imageUrl: string | null;
  partner: { name: string } | null;
  gemCost: number;
  left: number | null;
  canGet: boolean;
  whyNot: string | null;
  validUntil: string | null;
};
type Redemption = { id: string; code: string; gems: number; status: string; createdAt: string; usedAt: string | null; reward: Reward };

// Rewards marketplace: Volunteers spend gems on partner rewards and show the code to the partner.
export default function Rewards() {
  const toast = useToast();
  const [tab, setTab] = useState<'SHOP' | 'MINE'>('SHOP');
  const shop = useApi<{ spendableGems: number; rewards: Reward[] }>('/rewards');
  const mine = useApi<{ redemptions: Redemption[] }>(tab === 'MINE' ? '/users/me/rewards' : null);
  const [pick, setPick] = useState<Reward | null>(null);
  const [got, setGot] = useState<Redemption | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <Screen onRefresh={() => (tab === 'SHOP' ? shop.refresh() : mine.refresh())}>
      <TopBar
        title="Rewards"
        right={
          <Row gap={1}>
            <GemIcon size={18} />
            <Txt v="bodyLgStrong" color={colors.contrast}>
              {shop.data?.spendableGems ?? '–'}
            </Txt>
          </Row>
        }
      />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'SHOP', label: 'Rewards' },
          { value: 'MINE', label: 'My rewards' },
        ]}
      />
      <View style={{ height: space(4) }} />
      {tab === 'SHOP' ? (
        shop.loading ? (
          <ListSkeleton rows={4} />
        ) : shop.error ? (
          <ErrorState message={shop.error.message} onRetry={shop.reload} />
        ) : shop.data!.rewards.length === 0 ? (
          <Empty icon="gift" title="No rewards yet" body="Partner rewards will show here. Keep collecting gems!" />
        ) : (
          <View style={{ gap: space(3) }}>
            {shop.data!.rewards.map((r) => (
              <Card key={r.id} tone="white" onPress={() => setPick(r)}>
                <Row gap={3}>
                  {r.imageUrl ? <Image source={{ uri: r.imageUrl }} style={{ width: 56, height: 56, borderRadius: radius.md }} /> : <View style={{ width: 56, height: 56, borderRadius: radius.md, backgroundColor: colors.card }} />}
                  <View style={{ flex: 1, gap: 4 }}>
                    <Txt v="bodyLgStrong" color={colors.contrast}>
                      {r.title}
                    </Txt>
                    {r.partner ? <Txt v="bodySm">{r.partner.name}</Txt> : null}
                    {r.whyNot ? (
                      <Txt v="bodySm" color={colors.mutedForeground}>
                        {r.whyNot}
                      </Txt>
                    ) : null}
                  </View>
                  <Row gap={1}>
                    <GemIcon size={16} />
                    <Txt v="bodyLgStrong" color={colors.contrast}>
                      {r.gemCost}
                    </Txt>
                  </Row>
                </Row>
              </Card>
            ))}
          </View>
        )
      ) : mine.loading ? (
        <ListSkeleton rows={3} />
      ) : (mine.data?.redemptions ?? []).length === 0 ? (
        <Empty icon="gift" title="No rewards yet" body="Rewards you get with gems show here with their codes." />
      ) : (
        <View style={{ gap: space(3) }}>
          {mine.data!.redemptions.map((x) => (
            <Card key={x.id} tone="white">
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt v="bodyLgStrong" color={colors.contrast} style={{ flex: 1 }}>
                  {x.reward.title}
                </Txt>
                <Tag label={x.status === 'ISSUED' ? 'Ready to use' : x.status === 'USED' ? 'Used' : 'Cancelled'} tone={x.status === 'ISSUED' ? 'success' : 'muted'} />
              </Row>
              <Txt v="headingLg" color={colors.contrast} style={{ marginTop: space(3), letterSpacing: 2 }}>
                {x.code}
              </Txt>
              {x.reward.howToUse ? <Txt v="bodySm" style={{ marginTop: space(2) }}>{x.reward.howToUse}</Txt> : null}
              <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: space(2) }}>
                Got on {shortDate(x.createdAt)} for {x.gems} gems
              </Txt>
            </Card>
          ))}
        </View>
      )}

      <Popup visible={!!pick} onClose={() => setPick(null)} icon="gift" title={pick?.title ?? ''} body={[pick?.description, pick?.validUntil ? `Valid until ${shortDate(pick.validUntil)}` : null].filter(Boolean).join('\n\n')}>
        {pick?.whyNot ? <Banner tone="warning" title={pick.whyNot} /> : null}
        <Button
          label={`Get it for ${pick?.gemCost ?? 0} gems`}
          disabled={!pick?.canGet}
          loading={busy}
          onPress={async () => {
            if (!pick) return;
            setBusy(true);
            try {
              const r = await api<Redemption>(`/rewards/${pick.id}/redeem`, { method: 'POST' });
              setPick(null);
              setGot(r);
              shop.reload();
            } catch (e) {
              toast((e as Error).message, 'error');
            } finally {
              setBusy(false);
            }
          }}
        />
        <Button kind="ghost" label="Not now" onPress={() => setPick(null)} />
      </Popup>
      <Popup visible={!!got} onClose={() => setGot(null)} icon="check-circle" title="It’s yours!" body={`Show this code to ${got?.reward.partner?.name ?? 'the partner'}: ${got?.code ?? ''}`}>
        <Button
          label="See my rewards"
          onPress={() => {
            setGot(null);
            setTab('MINE');
          }}
        />
      </Popup>
    </Screen>
  );
}
