import { View } from 'react-native';
import { Card, ErrorState, Icon, ListSkeleton, Row, Screen, Tag, TopBar, Txt } from '@/components/ui';
import { colors, space } from '@/lib/theme';
import type { GemActivity } from '@/lib/types';
import { useApi } from '@/lib/useApi';

// The gem table: what earns gems and what the Volunteer has done.
export default function GemTable() {
  const { data, error, loading, reload } = useApi<{ activities: GemActivity[] }>('/gems/activities');
  return (
    <Screen>
      <TopBar title="Ways to earn gems" />
      <Txt style={{ marginBottom: space(4) }}>Gems are for good deeds outside approved projects. Activities marked “Required” must be done to win monthly awards.</Txt>
      {loading ? (
        <ListSkeleton rows={6} h={72} />
      ) : error ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : (
        <View style={{ gap: space(3) }}>
          {data!.activities.map((a) => (
            <Card key={a.id} tone="white">
              <Row gap={3}>
                <Icon name={a.done ? 'check-circle' : 'circle'} size={20} color={a.done ? colors.success : colors.mutedForeground} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Txt v="bodyLgStrong" color={colors.contrast}>
                    {a.name}
                  </Txt>
                  {a.description ? <Txt v="bodySm">{a.description}</Txt> : null}
                  <Row gap={2}>
                    {a.compulsory && <Tag label="Required" tone="accent" />}
                    {a.kind === 'AUTO' && <Tag label="Automatic" tone="info" />}
                    {a.timesDone > 0 && <Tag label={`Done ${a.timesDone}×`} tone="success" />}
                  </Row>
                </View>
                <Txt v="headingSm" color={colors.contrast}>
                  {a.gems}
                </Txt>
              </Row>
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}
