import { router } from 'expo-router';
import { ClubTypeChoice } from '@/components/ClubTypeChoice';
import { TopBar, Txt } from '@/components/ui';
import { useSession } from '@/lib/session';
import { space } from '@/lib/theme';

// Onboarding 7 to 9: district, school or university club, or independent. Everyone can pick any of
// them, whatever they chose under "I am a" and whatever their email.
export default function ClubTypeStep() {
  const { club } = useSession();
  const removed = club?.state === 'REMOVED' || club?.state === 'REJECTED';
  // "Your details" is the step before, and is still open with the answers unless the app was restarted.
  const back = () => (router.canGoBack() ? router.back() : router.replace('/onboarding/details'));
  return (
    <ClubTypeChoice
      header={
        <>
          <TopBar title="Pick your club" onBack={removed ? undefined : back} />
          <Txt v="bodyLg" style={{ marginBottom: space(6) }}>
            Pick what fits you now. You can change your club at any time in your profile.
          </Txt>
        </>
      }
    />
  );
}
