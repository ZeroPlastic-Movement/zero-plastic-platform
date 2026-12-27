import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ClubPicker } from '@/components/ClubPicker';
import { TopBar, useToast } from '@/components/ui';
import { goHome, useSession } from '@/lib/session';
import { colors } from '@/lib/theme';
import type { ClubType } from '@/lib/types';

const TITLE: Record<ClubType, string> = { DISTRICT: 'Pick your district club', SCHOOL: 'Pick your school', UNIVERSITY: 'Pick your university club' };

// Onboarding 10 to 13, and the second step of "Change club": pick the club. Joins at once.
export default function PickClub() {
  const params = useLocalSearchParams<{ type: ClubType }>();
  const type: ClubType = params.type && params.type in TITLE ? params.type : 'DISTRICT';
  const { reload } = useSession();
  const toast = useToast();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top']}>
      <ClubPicker
        type={type}
        header={<TopBar title={TITLE[type]} />}
        onDone={async (message) => {
          toast(message);
          await goHome(reload);
        }}
      />
    </SafeAreaView>
  );
}
