import { useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ClubPicker } from '@/components/ClubPicker';
import { Button, Popup, TopBar, Txt } from '@/components/ui';
import { goHome, useSession } from '@/lib/session';
import { colors, space } from '@/lib/theme';

// My Profile 7 and 8: a removed Volunteer picks a new club (joins straight away) or logs out.
export default function Removed() {
  const { me, club, reload, signOut } = useSession();
  const [intro, setIntro] = useState(true);
  const student = me?.profile?.volunteerType === 'UNIVERSITY_STUDENT';
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top']}>
      <ClubPicker
        type={student ? undefined : 'DISTRICT'}
        allowTypeFilter={student}
        mode="join"
        header={
          <>
            <TopBar title="Pick a club" onBack={null} />
            <Txt style={{ marginBottom: space(4) }}>Your points and gems stay with you.</Txt>
          </>
        }
        onJoined={() => goHome(reload)}
      />
      <Popup
        visible={intro}
        onClose={() => setIntro(false)}
        icon="user-x"
        iconTone="error"
        title={`You were removed from ${club?.lastDecision?.clubName ?? 'your club'}`}
        body={club?.lastDecision?.reason ? `Reason: ${club.lastDecision.reason}` : 'Pick a new club to keep volunteering.'}
      >
        <Button label="Pick a club" onPress={() => setIntro(false)} />
        <Button kind="ghost" label="Log out" onPress={() => void signOut()} />
      </Popup>
    </SafeAreaView>
  );
}
