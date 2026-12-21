import { router } from 'expo-router';
import { View } from 'react-native';
import { BottomBar, Button, Card, Empty, ErrorState, ListSkeleton, Row, Screen, Tag, TopBar, Txt } from '@/components/ui';
import { ago } from '@/lib/format';
import { colors, space } from '@/lib/theme';
import type { FounderMessage } from '@/lib/types';
import { useApi } from '@/lib/useApi';

// Tell the Founder: complaints and suggestions go straight to the founder, who is the only
// person who can read them. This screen lists what the Volunteer has sent.
export default function Founder() {
  const mine = useApi<FounderMessage[]>('/users/me/founder-messages');

  return (
    <Screen
      footer={
        <BottomBar>
          <Button label="Write to the Founder" onPress={() => router.push('/founder-new')} />
        </BottomBar>
      }
      onRefresh={mine.refresh}
    >
      <TopBar title="Tell the Founder" />
      <Card style={{ marginBottom: space(5) }}>
        <Txt>
          Have a complaint or an idea? Write to the Founder directly. Only the Founder reads these messages, not your club’s leaders.
        </Txt>
      </Card>
      {mine.loading ? (
        <ListSkeleton rows={3} />
      ) : mine.error ? (
        <ErrorState message={mine.error.message} onRetry={mine.reload} />
      ) : !mine.data?.length ? (
        <Empty icon="send" title="No messages yet" body="What you send shows here, with whether the Founder has read it." />
      ) : (
        <View style={{ gap: space(3) }}>
          {mine.data.map((m) => (
            <Card key={m.id} tone="white" style={{ borderWidth: 1, borderColor: colors.border }}>
              <Row gap={2} style={{ marginBottom: space(2), flexWrap: 'wrap' }}>
                <Tag label={m.kind === 'COMPLAINT' ? 'Complaint' : 'Suggestion'} tone={m.kind === 'COMPLAINT' ? 'amber' : 'info'} />
                <Tag label={m.status === 'NEW' ? 'Sent' : m.status === 'READ' ? 'Read by the Founder' : 'Closed'} tone={m.status === 'NEW' ? 'outline' : m.status === 'READ' ? 'success' : 'muted'} />
              </Row>
              <Txt v="headingSm" color={colors.contrast}>
                {m.subject}
              </Txt>
              <Txt style={{ marginTop: space(1) }} lines={4}>
                {m.body}
              </Txt>
              <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: space(2) }}>
                {ago(m.createdAt)}
                {m.attachments.length ? ` · ${m.attachments.length} photo${m.attachments.length > 1 ? 's' : ''}` : ''}
              </Txt>
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}
