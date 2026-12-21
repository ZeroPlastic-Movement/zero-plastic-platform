import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Icon, Screen, Txt } from '@/components/ui';
import { secure } from '@/lib/storage';
import { colors, space } from '@/lib/theme';

const ASKED = 'zp.locationAsked';

// Onboarding 6: location permission, asked once before club selection. "Not now" still continues.
export default function LocationStep() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    secure.get(ASKED).then((v) => (v ? router.replace('/onboarding/type') : setReady(true)));
  }, []);
  async function next(ask: boolean) {
    await secure.set(ASKED, '1');
    if (ask) await Location.requestForegroundPermissionsAsync().catch(() => null);
    router.replace('/onboarding/type');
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
      <Button label="Allow location" onPress={() => next(true)} />
      <Button kind="ghost" label="Not now" onPress={() => next(false)} style={{ marginTop: space(2) }} />
    </Screen>
  );
}
