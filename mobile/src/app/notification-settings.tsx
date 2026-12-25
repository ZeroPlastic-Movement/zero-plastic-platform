import { View } from 'react-native';
import { ErrorState, Icon, ListSkeleton, Row, Screen, SectionLabel, Switch, TopBar, Txt, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { colors, space } from '@/lib/theme';
import type { AlertSwitch } from '@/lib/types';
import { useApi } from '@/lib/useApi';

// Notifications 4: switches only control phone alerts; everything still shows in the list.
export default function NotificationSettings() {
  const toast = useToast();
  const { data, error, loading, reload, setData } = useApi<{ alerts: AlertSwitch[] }>('/notifications/settings?feed=1');
  const groups = [...new Set((data?.alerts ?? []).map((a) => a.group))];

  async function set(a: AlertSwitch, on: boolean) {
    setData((d) => (d ? { alerts: d.alerts.map((x) => (x.type === a.type ? { ...x, on } : x)) } : d));
    try {
      await api('/notifications/settings?feed=1', { method: 'PUT', body: { type: a.type, on } });
    } catch (e) {
      toast((e as Error).message, 'error');
      reload();
    }
  }

  return (
    <Screen>
      <TopBar title="Notification settings" />
      <Txt>These switches only control alerts on your phone. Everything still shows in your notifications list.</Txt>
      {loading ? (
        <ListSkeleton rows={6} h={56} />
      ) : error ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : (
        groups.map((g) => (
          <View key={g}>
            <SectionLabel>{g}</SectionLabel>
            {data!.alerts
              .filter((a) => a.group === g)
              .map((a) => (
                <Row key={a.type} gap={3} style={{ paddingVertical: space(3), borderBottomWidth: 1, borderBottomColor: colors.border }}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Row gap={1}>
                      <Txt v="bodyLgStrong" color={colors.contrast}>
                        {a.label}
                      </Txt>
                      {a.locked ? <Icon name="lock" size={14} color={colors.mutedForeground} /> : null}
                    </Row>
                    <Txt v="bodySm" color={colors.mutedForeground}>
                      {a.hint}
                    </Txt>
                  </View>
                  <Switch on={a.on} disabled={a.locked} onChange={(v) => set(a, v)} />
                </Row>
              ))}
          </View>
        ))
      )}
    </Screen>
  );
}
