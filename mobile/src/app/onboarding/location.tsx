import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Icon, Screen, Txt } from '@/components/ui';
import { firstClubStep } from '@/lib/club';
import { useSession } from '@/lib/session';
import { LOCATION_ASKED, secure } from '@/lib/storage';
import { colors, space } from '@/lib/theme';

// Onboarding 6: location permission, asked once before club selection. "Not now" still continues.
export default function LocationStep() {
  const { me } = useSession();
  const next = firstClubStep(me?.profile?.volunteerType);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    secure.get(LOCATION_ASKED).then((v) => (v ? router.replace(next) : setReady(true)));
    // Decided once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function go(ask: boolean) {
    await secure.set(LOCATION_ASKED, '1');
    if (ask) await Location.requestForegroundPermissionsAsync().catch(() => null);
    router.replace(next);
  }
  if (!ready) return null;
  return (
    <Screen>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(4) }}>
        <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', marginBottom: space(6) }}>
          <Icon name="map-pin" size={40} color={colors.brandAccent} />
        </View>
        <Txt v="headingLg" color={colors.contrast} center>
          Check in when you arrive
        </Txt>
        <Txt v="bodyLg" center style={{ marginTop: space(3) }}>
          We use your location to check you in at projects and show projects near you. We only use it while you use the app.
        </Txt>
      </View>
      <Button label="Allow location" onPress={() => go(true)} />
      <Button kind="ghost" label="Not now" onPress={() => go(false)} style={{ marginTop: space(2) }} />
    </Screen>
  );
}
