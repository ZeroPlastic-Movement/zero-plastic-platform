import { Redirect } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Empty } from '@/components/ui';
import { homeFor, useSession } from '@/lib/session';
import { colors } from '@/lib/theme';

/** Sends the Volunteer to where they belong: welcome, an onboarding step, or Home. */
export default function Index() {
  const { status, me, club, reload } = useSession();
  const [busy, setBusy] = useState(false);
  if (status === 'loading') return <View style={{ flex: 1, backgroundColor: colors.brandDark }} />;
  if (status === 'offline') {
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: colors.background }}>
        <Empty
          icon="wifi-off"
          title="We can’t connect"
          body="Check your internet and try again. You’re still signed in."
          action={
            <Button
              label="Try again"
              loading={busy}
              onPress={() => {
                setBusy(true);
                void reload().finally(() => setBusy(false));
              }}
            />
          }
        />
      </View>
    );
  }
  if (status === 'signedOut') return <Redirect href="/welcome" />;
  return <Redirect href={homeFor(me, club) as never} />;
}
