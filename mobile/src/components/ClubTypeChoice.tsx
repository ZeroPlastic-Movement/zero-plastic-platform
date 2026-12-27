import { router } from 'expo-router';
import { useState } from 'react';
import { api } from '@/lib/api';
import { CLUB_TYPE, tooOldForSchool } from '@/lib/club';
import { goHome, useSession } from '@/lib/session';
import type { ClubState, ClubType } from '@/lib/types';
import { Banner, BottomBar, Button, Popup, Screen, SelectCard, useToast } from './ui';
import { LeavingNote, StillStudent, useStillStudent } from './ClubChange';

const CARDS: { type: ClubType; subtitle: string }[] = [
  { type: 'DISTRICT', subtitle: 'The club for where you live.' },
  { type: 'SCHOOL', subtitle: 'For school students up to age 18.' },
  { type: 'UNIVERSITY', subtitle: 'For university students. You can verify later with your university email.' },
];

/** Which kind of club: used at sign-up, after leaders removed someone, and for "Change club" in the profile. */
export function ClubTypeChoice({ header }: { header: React.ReactNode }) {
  const { me, club, reload } = useSession();
  const toast = useToast();
  const type = me?.profile?.volunteerType;
  const noSchool = tooOldForSchool(me?.profile?.birthday);
  const [pick, setPick] = useState<ClubType | 'INDEPENDENT' | null>(
    // At sign-up, what they said under "I am a" is a good first choice. They can pick any other.
    club?.current || club?.state === 'INDEPENDENT' ? null : type === 'UNIVERSITY_STUDENT' ? 'UNIVERSITY' : type === 'SCHOOL_STUDENT' && !noSchool ? 'SCHOOL' : null,
  );
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const still = useStillStudent();

  async function goIndependent() {
    setBusy(true);
    setError(null);
    try {
      await api<ClubState>('/clubs/me/independent', { method: 'POST' });
      await still.save();
      setConfirm(false);
      toast('You’re an independent Volunteer now');
      await goHome(reload);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      footer={
        <BottomBar>
          <Button
            label="Continue"
            disabled={!pick}
            onPress={() => {
              if (pick === 'INDEPENDENT') {
                setError(null);
                setConfirm(true);
              } else router.push({ pathname: '/onboarding/clubs', params: { type: pick! } });
            }}
          />
        </BottomBar>
      }
    >
      {header}
      {CARDS.map((c) => (
        <SelectCard
          key={c.type}
          icon={CLUB_TYPE[c.type].icon}
          title={CLUB_TYPE[c.type].label}
          subtitle={c.subtitle}
          selected={pick === c.type}
          disabled={c.type === 'SCHOOL' && noSchool}
          onPress={() => setPick(c.type)}
        />
      ))}
      {club?.state === 'INDEPENDENT' ? null : (
        <SelectCard icon="user" title="Independent" subtitle="No club. Join any project you like." selected={pick === 'INDEPENDENT'} onPress={() => setPick('INDEPENDENT')} />
      )}
      <Popup
        visible={confirm}
        onClose={() => setConfirm(false)}
        icon="user"
        iconTone="info"
        title="Volunteer without a club?"
        body="You can join any project, earn marks and gems, and get your certificate. You can join a club at any time."
      >
        <LeavingNote />
        <StillStudent value={still.value} onChange={still.set} />
        {error ? <Banner tone="error" title={error} /> : null}
        <Button label="Be independent" loading={busy} onPress={goIndependent} />
        <Button kind="ghost" label="Cancel" onPress={() => setConfirm(false)} />
      </Popup>
    </Screen>
  );
}
