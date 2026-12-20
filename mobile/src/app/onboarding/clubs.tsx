import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ClubPicker } from '@/components/ClubPicker';
import { TopBar, useToast } from '@/components/ui';
import { goHome, useSession } from '@/lib/session';
import { colors } from '@/lib/theme';
import type { ClubType } from '@/lib/types';

// Onboarding 10 to 13: pick a district club (joins at once) or a university club (sends a request).
export default function PickClub() {
  const { type } = useLocalSearchParams<{ type: ClubType }>();
  const { reload } = useSession();
  const toast = useToast();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top']}>
      <ClubPicker
        type={type === 'UNIVERSITY' ? 'UNIVERSITY' : 'DISTRICT'}
        mode="join"
        header={<TopBar title={type === 'UNIVERSITY' ? 'Pick your university club' : 'Pick your district club'} />}
        onJoined={async ({ status, club }) => {
          if (status === 'ACTIVE') toast(`Welcome to ${club.name}`);
          await goHome(reload);
        }}
      />
    </SafeAreaView>
  );
}
