import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ClubPicker } from '@/components/ClubPicker';
import { TopBar, useToast } from '@/components/ui';
import { useSession } from '@/lib/session';
import { colors } from '@/lib/theme';

// My Profile 3 to 5: switch club. District clubs move you at once; university clubs ask first.
export default function SwitchClub() {
  const { me, club, reload } = useSession();
  const toast = useToast();
  const student = me?.profile?.volunteerType === 'UNIVERSITY_STUDENT';
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top']}>
      <ClubPicker
        mode="switch"
        type={student ? undefined : 'DISTRICT'}
        allowTypeFilter={student}
        currentClubId={club?.current?.clubId}
        header={<TopBar title="Switch club" />}
        onJoined={async ({ status, club: c }) => {
          await reload();
          toast(status === 'ACTIVE' ? `You’re now in ${c.name}` : `Request sent to ${c.name}`);
          router.back();
        }}
      />
    </SafeAreaView>
  );
}
