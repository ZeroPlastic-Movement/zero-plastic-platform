import { router } from 'expo-router';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Empty, ErrorState, IconButton, LinkText, ListSkeleton, Row, TopBar, Txt, useBottomGap, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { ago } from '@/lib/format';
import { openLink } from '@/lib/links';
import { colors, radius, space } from '@/lib/theme';
import type { Notification } from '@/lib/types';
import { useApi } from '@/lib/useApi';

// Notifications (Journey 10): unread rows have a fill and a dot; tapping opens the related screen.
export default function Notifications() {
  const toast = useToast();
  const bottomGap = useBottomGap();
  const { data, error, loading, reload, refresh, refreshing, setData } = useApi<{ items: Notification[]; unread: number }>('/notifications');

  async function open(n: Notification) {
    if (!n.read) {
      setData((d) => (d ? { ...d, unread: Math.max(0, d.unread - 1), items: d.items.map((x) => (x.id === n.id ? { ...x, read: true } : x)) } : d));
      void api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});
    }
    openLink(n.link);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top']}>
      <View style={{ paddingHorizontal: space(4) }}>
        <TopBar title="Notifications" right={<IconButton name="settings" label="Notification settings" onPress={() => router.push('/notification-settings')} />} />
        {(data?.unread ?? 0) > 0 && (
          <Row style={{ justifyContent: 'flex-end', marginBottom: space(2) }}>
            <LinkText
              label="Mark all read"
              icon={null}
              onPress={async () => {
                await api('/notifications/read-all', { method: 'POST' });
                setData((d) => (d ? { ...d, unread: 0, items: d.items.map((x) => ({ ...x, read: true })) } : d));
                toast('All marked as read');
              }}
            />
          </Row>
        )}
      </View>
      {loading ? (
        <View style={{ paddingHorizontal: space(4) }}>
          <ListSkeleton rows={6} h={72} />
        </View>
      ) : error ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : (
        <FlatList
          data={data?.items ?? []}
          keyExtractor={(n) => n.id}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
          contentContainerStyle={{ paddingHorizontal: space(4), paddingBottom: space(8) + bottomGap, gap: space(2), flexGrow: 1 }}
          ListEmptyComponent={<Empty icon="bell" title="No notifications yet" body="We’ll let you know about new projects, points and gem claims here." />}
          renderItem={({ item: n }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => open(n)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                gap: space(3),
                padding: space(4),
                borderRadius: radius.lg,
                backgroundColor: n.read ? colors.background : colors.card,
                borderWidth: n.read ? 1 : 0,
                borderColor: colors.border,
                opacity: pressed ? 0.85 : 1,
              })}
            >
              <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: n.read ? 'transparent' : colors.brandAccent }} />
              <View style={{ flex: 1, gap: 4 }}>
                <Txt v="bodyLgStrong" color={colors.contrast}>
                  {n.title}
                </Txt>
                {n.body ? <Txt v="bodyMd">{n.body}</Txt> : null}
                <Txt v="bodySm" color={colors.mutedForeground}>
                  {ago(n.createdAt)}
                </Txt>
              </View>
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}
