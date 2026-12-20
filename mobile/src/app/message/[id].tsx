import { useLocalSearchParams } from 'expo-router';
import { ErrorState, H, ListSkeleton, Screen, TopBar, Txt } from '@/components/ui';
import { shortDate, time } from '@/lib/format';
import { colors, space } from '@/lib/theme';
import { useApi } from '@/lib/useApi';

type Message = { id: string; club: { name: string } | null; title: string; body: string; project: { title: string } | null; sentAt: string | null };

// A message from the Volunteer's club leaders.
export default function MessageView() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: m, error, loading, reload } = useApi<Message>(`/notifications/messages/${id}`);
  return (
    <Screen>
      <TopBar title="Message" />
      {loading ? (
        <ListSkeleton rows={2} />
      ) : error || !m ? (
        <ErrorState message={error?.message ?? ''} onRetry={reload} />
      ) : (
        <>
          <Txt v="bodySm" color={colors.mutedForeground}>
            {m.club?.name}
            {m.sentAt ? ` · ${shortDate(m.sentAt)} ${time(m.sentAt)}` : ''}
          </Txt>
          <H v="headingLg" style={{ marginVertical: space(3) }}>
            {m.title}
          </H>
          {m.project ? (
            <Txt v="bodySmStrong" color={colors.info} style={{ marginBottom: space(3) }}>
              About: {m.project.title}
            </Txt>
          ) : null}
          <Txt v="bodyLg">{m.body}</Txt>
        </>
      )}
    </Screen>
  );
}
