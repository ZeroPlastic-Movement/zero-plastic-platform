import { router } from 'expo-router';
import { View } from 'react-native';
import { Banner, Button, Icon, Screen, Txt } from '@/components/ui';
import { useSession } from '@/lib/session';
import { colors, space } from '@/lib/theme';

// Onboarding 15: the club turned the request down. Shows their reason; pick another club.
export default function Rejected() {
  const { club, signOut } = useSession();
  return (
    <Screen>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(4) }}>
        <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: colors.errorLight, alignItems: 'center', justifyContent: 'center', marginBottom: space(6) }}>
          <Icon name="x-circle" size={40} color={colors.error} />
        </View>
        <Txt v="headingLg" color={colors.contrast} center>
          Request not approved
        </Txt>
        <Txt v="bodyLg" center style={{ marginTop: space(3), marginBottom: space(5) }}>
          {club?.lastDecision?.clubName ?? 'The club'} couldn’t approve your request.
        </Txt>
        {club?.lastDecision?.reason ? <Banner tone="error" title="Reason from the club" body={club.lastDecision.reason} /> : null}
      </View>
      <Button label="Pick another club" onPress={() => router.replace('/onboarding/type')} />
      <Button kind="ghost" label="Log out" onPress={() => void signOut()} style={{ marginTop: space(2) }} />
    </Screen>
  );
}
