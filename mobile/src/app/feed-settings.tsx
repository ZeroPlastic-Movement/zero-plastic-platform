import { useState } from 'react';
import { View } from 'react-native';
import { Banner, Card, ErrorState, ListRow, ListSkeleton, LinkText, Row, Screen, SectionLabel, Switch, TopBar, Txt, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { colors, space } from '@/lib/theme';
import type { FeedSettings } from '@/lib/types';
import { useApi } from '@/lib/useApi';

// The Volunteer's own switch for the Feed. If leaders hid them in the portal, it is locked.
export default function FeedSettingsScreen() {
  const toast = useToast();
  const res = useApi<FeedSettings>('/users/me/feed/settings');
  const [busy, setBusy] = useState(false);
  const d = res.data;

  async function change(show: boolean) {
    setBusy(true);
    try {
      const next = await api<FeedSettings>('/users/me/feed/settings', { method: 'PUT', body: { show } });
      res.setData(() => next);
    } catch (e) {
      toast((e as Error).message, 'error');
      void res.reload();
    } finally {
      setBusy(false);
    }
  }

  async function unblock(id: string, name: string) {
    try {
      await api(`/users/me/feed/blocks/${id}`, { method: 'DELETE' });
      res.setData((x) => (x ? { ...x, blocked: x.blocked.filter((b) => b.id !== id) } : x));
      toast(`${name} is unblocked`);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  return (
    <Screen onRefresh={res.refresh} refreshing={res.refreshing}>
      <TopBar title="Feed settings" />
      {!d ? (
        res.loading ? <ListSkeleton rows={2} /> : <ErrorState message={res.error?.message ?? 'Please try again.'} onRetry={res.reload} />
      ) : (
        <>
          {d.lockedByStaff ? (
            <View style={{ marginBottom: space(4) }}>
              <Banner tone="warning" title="Your club leaders have hidden your profile" body="Nobody sees you in the Feed. Talk to your club leaders to change it." />
            </View>
          ) : null}
          <Card tone="white">
            <Row gap={3}>
              <View style={{ flex: 1 }}>
                <Txt v="bodyLgStrong" color={colors.contrast}>
                  Show me in the Feed
                </Txt>
                <Txt style={{ marginTop: space(1) }}>
                  {d.show
                    ? 'Volunteers you’ve met at a project can find you.'
                    : d.startsHidden && !d.lockedByStaff
                      ? 'You’re hidden. Volunteers under 18 start hidden. Ask a parent or guardian before you switch this on.'
                      : 'You’re hidden. Nobody can find you in the Feed.'}
                </Txt>
              </View>
              <Switch label="Show me in the Feed" on={d.show} disabled={busy || d.lockedByStaff} onChange={(v) => void change(v)} />
            </Row>
          </Card>
          <SectionLabel>What people see</SectionLabel>
          <ListRow icon="check" title="Your profile photo and name" />
          <ListRow icon="check" title="Your marks and level" />
          <ListRow icon="check" title="The projects you took part in" />
          <SectionLabel>Never shown in the Feed</SectionLabel>
          <ListRow icon="lock" title="Phone number" />
          <ListRow icon="lock" title="Email address" />
          <ListRow icon="lock" title="Birthday" />
          {d.blocked.length > 0 ? (
            <>
              <SectionLabel>Blocked</SectionLabel>
              {d.blocked.map((b) => (
                <ListRow key={b.id} title={b.name} right={<LinkText label="Unblock" icon={null} onPress={() => void unblock(b.id, b.name)} />} />
              ))}
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}
