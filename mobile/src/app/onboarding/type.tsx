import { router } from 'expo-router';
import { useState } from 'react';
import { BottomBar, Button, Popup, Screen, SelectCard, TopBar, Txt } from '@/components/ui';
import { useSession } from '@/lib/session';
import { colors, space } from '@/lib/theme';

type Pick = 'DISTRICT' | 'UNIVERSITY' | 'INDEPENDENT';

// Onboarding 7 to 9: pick District, University or Independent (coming soon).
export default function ClubTypeStep() {
  const { me, club } = useSession();
  const [pick, setPick] = useState<Pick | null>(null);
  const [soon, setSoon] = useState(false);
  const student = me?.profile?.volunteerType === 'UNIVERSITY_STUDENT';
  const removed = club?.state === 'REMOVED' || club?.state === 'REJECTED';
  // "Your details" is the step before, and is still open with the answers unless the app was restarted.
  const back = () => (router.canGoBack() ? router.back() : router.replace('/onboarding/details'));

  return (
    <Screen
      footer={
        <BottomBar>
          <Button
            label="Continue"
            disabled={!pick}
            onPress={() => router.push({ pathname: '/onboarding/clubs', params: { type: pick === 'UNIVERSITY' ? 'UNIVERSITY' : 'DISTRICT' } })}
          />
        </BottomBar>
      }
    >
      <TopBar title="Pick your club" onBack={removed ? undefined : back} />
      <Txt v="bodyLg" style={{ marginBottom: space(6) }}>
        Every Volunteer belongs to one club. To change club later, ask your club leaders.
      </Txt>
      <SelectCard
        icon="map"
        title="District club"
        subtitle="Join the club for where you live. No approval needed."
        selected={pick === 'DISTRICT'}
        onPress={() => setPick('DISTRICT')}
      />
      <SelectCard
        icon="book-open"
        title="University club"
        subtitle={student ? 'Your university’s club. Leaders approve new Volunteers.' : 'For university students only.'}
        selected={pick === 'UNIVERSITY'}
        disabled={!student}
        onPress={() => student && setPick('UNIVERSITY')}
      />
      <SelectCard icon="user" title="Independent" subtitle="Coming soon" onPress={() => setSoon(true)} />
      <Popup visible={soon} onClose={() => setSoon(false)} icon="clock" iconTone="info" title="Coming soon" body="Independent volunteering isn’t open yet. Please pick a district or university club for now.">
        <Button label="Pick a club" onPress={() => setSoon(false)} />
      </Popup>
      <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: space(2) }}>
        Not sure? Pick your district club.
      </Txt>
    </Screen>
  );
}
