import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Button, Popup } from '@/components/ui';
import { time } from '@/lib/format';
import { secure } from '@/lib/storage';
import type { MyProjectItem } from '@/lib/types';
import { useApi } from '@/lib/useApi';

const SEEN = 'auto-check-out-seen';
const RECENT_MS = 7 * 24 * 60 * 60 * 1000;

const endOf = (p: MyProjectItem) => new Date(p.startAt).getTime() + p.durationMinutes * 60_000;

// After project 5: the Volunteer forgot to check out, so the system checked them out at the end time.
// Shows once per project, on the next app open (Home), for projects that ended in the last 7 days.
export function AutoCheckOutPopup() {
  const past = useApi<{ items: MyProjectItem[] }>('/users/me/projects', { when: 'PAST' });
  const [seen, setSeen] = useState<string[] | null>(null);
  const [now] = useState(() => Date.now());

  useEffect(() => {
    secure
      .get(SEEN)
      .then((v) => setSeen(v ? (JSON.parse(v) as string[]) : []))
      .catch(() => setSeen([]));
  }, []);

  const project =
    seen === null
      ? undefined
      : (past.data?.items ?? []).find(
          (p) =>
            p.format === 'IN_PERSON' &&
            !!p.attendance?.checkedInAt &&
            !p.attendance.checkedOutAt &&
            p.attendance.checkOutType === 'AUTO' &&
            !p.attendance.fixedByLeader &&
            now - endOf(p) < RECENT_MS &&
            !seen.includes(p.id),
        );

  async function close(openFeedback: boolean) {
    if (!project) return;
    const next = [...(seen ?? []), project.id].slice(-50);
    setSeen(next);
    await secure.set(SEEN, JSON.stringify(next)).catch(() => null);
    if (openFeedback) router.push({ pathname: '/project/[id]', params: { id: project.id, openFeedback: '1' } });
  }

  if (!project) return null;
  const pts = project.points?.points;
  return (
    <Popup
      visible
      onClose={() => void close(false)}
      icon="clock"
      iconTone="info"
      title="You forgot to check out"
      body={`We checked you out at ${time(new Date(endOf(project)).toISOString())}, when the project ended.${
        pts != null ? ` +${pts} possible points, granted once the leader reviews.` : ' Points are granted once the leader reviews.'
      }`}
    >
      <Button label="Add feedback" onPress={() => void close(true)} />
      <Button kind="ghost" label="Got it" onPress={() => void close(false)} />
    </Popup>
  );
}
