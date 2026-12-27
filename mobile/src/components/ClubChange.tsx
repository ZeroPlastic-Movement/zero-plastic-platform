import { useState } from 'react';
import { View } from 'react-native';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { colors, space } from '@/lib/theme';
import type { Positions, VolunteerType } from '@/lib/types';
import { useApi } from '@/lib/useApi';
import { Chip, Row, Txt } from './ui';

/** What leaving the current club means. Shows nothing for someone without a club. */
export function LeavingNote() {
  const { club } = useSession();
  const current = club?.current;
  const positions = useApi<Positions>(current ? '/users/me/positions' : null);
  if (!current) return null;
  const ending = (positions.data?.current ?? []).filter((p) => p.clubId === current.clubId).map((p) => p.title);
  return (
    <Txt center style={{ marginBottom: space(4) }}>
      You leave {current.clubName}. Your marks, gems, history and the projects you said yes to stay with you.
      {ending.length ? ` Your position there (${ending.join(', ')}) ends.` : ''}
    </Txt>
  );
}

/**
 * Someone leaving student life for a district club or no club can say so: it shows on their
 * profile, and lets them follow a university.
 */
export function useStillStudent() {
  const [value, set] = useState<VolunteerType | null>(null);
  return {
    value,
    set,
    /** Saved after the change of club. If it fails, the change still stands. */
    save: () => (value ? api('/users/me', { method: 'PATCH', body: { volunteerType: value } }).catch(() => null) : Promise.resolve(null)),
  };
}

export function StillStudent({ value, onChange }: { value: VolunteerType | null; onChange: (v: VolunteerType | null) => void }) {
  const { me, club } = useSession();
  const type = me?.profile?.volunteerType;
  // Only when changing from another club, not at sign-up, where they have just answered it.
  if (!club?.current || (type !== 'UNIVERSITY_STUDENT' && type !== 'SCHOOL_STUDENT')) return null;
  return (
    <View style={{ marginBottom: space(4) }}>
      <Txt v="bodyMdStrong" color={colors.contrast} center style={{ marginBottom: space(2) }}>
        I am now a
      </Txt>
      <Row gap={2} style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
        <Chip label="Still a student" selected={!value} onPress={() => onChange(null)} />
        <Chip label="Professional" selected={value === 'PROFESSIONAL'} onPress={() => onChange('PROFESSIONAL')} />
        <Chip label="Other" selected={value === 'OTHER'} onPress={() => onChange('OTHER')} />
      </Row>
    </View>
  );
}
