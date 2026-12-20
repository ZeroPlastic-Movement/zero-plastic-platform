import { Redirect } from 'expo-router';
import { View } from 'react-native';
import { homeFor, useSession } from '@/lib/session';
import { colors } from '@/lib/theme';

/** Sends the Volunteer to where they belong: welcome, an onboarding step, or Home. */
export default function Index() {
  const { status, me, club } = useSession();
  if (status === 'loading') return <View style={{ flex: 1, backgroundColor: colors.brandDark }} />;
  if (status === 'signedOut') return <Redirect href="/welcome" />;
  return <Redirect href={homeFor(me, club) as never} />;
}
