import { router } from 'expo-router';
import { View } from 'react-native';
import { Banner, Button, Row, SectionLabel, Txt } from '@/components/ui';
import { duration, num, shortDate } from '@/lib/format';
import { colors, space } from '@/lib/theme';
import type { OldApp } from '@/lib/types';

// Projects and marks from the previous app, under this app's own points history.
// Without a linked record: how to ask for it.
export function OldAppHistory({ oldApp }: { oldApp?: OldApp }) {
  if (!oldApp) return null;
  if (!oldApp.linked) {
    const { request, canAsk } = oldApp;
    if (request?.status === 'WAITING') {
      return (
        <View style={{ marginTop: space(6) }}>
          <Banner tone="warning" title="Finding your old app history" body="Your leaders are checking the old records. Your marks and projects show here when they find you." />
        </View>
      );
    }
    if (!canAsk) return null;
    return (
      <View style={{ marginTop: space(6) }}>
        <SectionLabel>Old app history</SectionLabel>
        {request?.status === 'REJECTED' ? (
          <Banner tone="error" title="We couldn’t add your old history" body={request.reason ?? 'You can ask again with another email or mobile number.'} />
        ) : (
          <Txt>Used our previous app? Your marks and projects from it can be added here.</Txt>
        )}
        <Button
          kind="outline"
          label={request?.status === 'REJECTED' ? 'Ask again' : 'Find my old app history'}
          style={{ marginTop: space(3) }}
          onPress={() => router.push('/old-history')}
        />
      </View>
    );
  }
  if (!oldApp.items.length) return null;
  return (
    <View style={{ marginTop: space(6) }}>
      <SectionLabel right={<Txt v="bodyMdStrong" color={colors.contrast}>{num(oldApp.points)} pts</Txt>}>Old app history</SectionLabel>
      <Txt v="bodySm" color={colors.mutedForeground}>
        Your projects in our previous app. They count in your points, level and certificate. Something missing? Tell your club leaders the project name and date.
      </Txt>
      {oldApp.items.map((it) => (
        <Row key={it.id} gap={3} style={{ paddingVertical: space(3), borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <View style={{ flex: 1, gap: 4 }}>
            <Txt v="bodyLgStrong" color={colors.contrast} lines={2}>
              {it.title}
            </Txt>
            <Txt v="bodySm" color={colors.mutedForeground}>
              {it.date ? shortDate(it.date) : 'No date'}
              {it.minutes ? ` · ${duration(it.minutes)}` : ''}
            </Txt>
            {it.noCheckOut ? <Txt v="bodySm">No check-out recorded, so you got the project’s full marks.</Txt> : null}
          </View>
          <Txt v="bodyLgStrong" color={colors.contrast}>
            +{num(it.points)}
          </Txt>
        </Row>
      ))}
    </View>
  );
}
