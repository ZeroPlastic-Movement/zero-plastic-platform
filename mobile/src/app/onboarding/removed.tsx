import { useState } from 'react';
import { ClubTypeChoice } from '@/components/ClubTypeChoice';
import { Button, Popup, TopBar, Txt } from '@/components/ui';
import { useSession } from '@/lib/session';
import { space } from '@/lib/theme';

// My Profile 7 and 8: a removed Volunteer picks a new club (joins straight away) or logs out.
export default function Removed() {
  const { club, signOut } = useSession();
  const [intro, setIntro] = useState(true);
  return (
    <>
      <ClubTypeChoice
        header={
          <>
            <TopBar title="Pick a club" onBack={null} />
            <Txt v="bodyLg" style={{ marginBottom: space(6) }}>
              Your marks and gems stay with you.
            </Txt>
          </>
        }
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
    </>
  );
}
