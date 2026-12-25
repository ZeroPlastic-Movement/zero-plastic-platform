import { useState } from 'react';
import { View } from 'react-native';
import { Avatar, Banner, Button, Card, Empty, ErrorState, Field, ListSkeleton, Row, Screen, SectionLabel, SelectCard, Sheet, Tag, TopBar, Txt, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { monthLabel } from '@/lib/format';
import { useSession } from '@/lib/session';
import { colors, space } from '@/lib/theme';
import type { ChapterVolunteer, MonthAward } from '@/lib/types';
import { useApi } from '@/lib/useApi';

type Nomination = { month: string; nomination: { nomineeId: string; name: string | null; photoUrl: string | null; verified?: boolean; reason: string } | null };
type Awards = { awards: MonthAward[]; chapterAwards: MonthAward[]; myChapterAwards: MonthAward[] };

// Volunteer of the Month: nominate someone in your chapter (one nomination a month, can be
// changed), and see the chapter and district winners.
export default function Month() {
  const toast = useToast();
  const { me } = useSession();
  const nomination = useApi<Nomination>('/users/me/nomination');
  const people = useApi<{ volunteers: ChapterVolunteer[] }>('/users/me/chapter-volunteers');
  const awards = useApi<Awards>('/users/me/month-awards');
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<ChapterVolunteer | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = nomination.data;
  const others = (people.data?.volunteers ?? []).filter((v) => v.userId !== me?.id);

  function start() {
    const cur = n?.nomination;
    setPick(cur ? others.find((v) => v.userId === cur.nomineeId) ?? null : null);
    setReason(cur?.reason ?? '');
    setError(null);
    setOpen(true);
  }

  async function save() {
    if (!pick) return;
    setBusy(true);
    setError(null);
    try {
      await api('/users/me/nomination', { method: 'PUT', body: { nomineeId: pick.userId, reason: reason.trim() } });
      setOpen(false);
      toast(`You nominated ${pick.name}`);
      nomination.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const a = awards.data;
  return (
    <Screen onRefresh={() => (nomination.refresh(), awards.refresh())}>
      <TopBar title="Volunteer of the Month" />
      {nomination.loading ? (
        <ListSkeleton rows={2} />
      ) : nomination.error ? (
        <ErrorState message={nomination.error.message} onRetry={nomination.reload} />
      ) : n ? (
        <Card>
          <Txt v="bodySmStrong" color={colors.mutedForeground}>
            YOUR NOMINATION · {monthLabel(n.month).toUpperCase()}
          </Txt>
          {n.nomination ? (
            <Row gap={3} style={{ marginTop: space(3) }}>
              <Avatar uri={n.nomination.photoUrl} verified={n.nomination.verified} name={n.nomination.name} size={44} />
              <View style={{ flex: 1 }}>
                <Txt v="bodyLgStrong" color={colors.contrast}>
                  {n.nomination.name}
                </Txt>
                <Txt v="bodySm" lines={2}>
                  {n.nomination.reason}
                </Txt>
              </View>
            </Row>
          ) : (
            <Txt style={{ marginTop: space(2) }}>Who in your chapter went the extra mile this month? Nominate them. You can change it until the month ends.</Txt>
          )}
          <Button kind={n.nomination ? 'outline' : 'primary'} small label={n.nomination ? 'Change nomination' : 'Nominate someone'} style={{ marginTop: space(3) }} disabled={!others.length} onPress={start} />
        </Card>
      ) : null}

      {awards.loading ? null : a ? (
        <>
          {a.myChapterAwards.length ? (
            <>
              <SectionLabel>Your wins</SectionLabel>
              {a.myChapterAwards.map((w) => (
                <Banner key={w.id} tone="success" title={`Chapter Volunteer of the Month, ${monthLabel(w.month)}`} body={w.chapter?.name} />
              ))}
            </>
          ) : null}
          <SectionLabel>Your chapter’s winners</SectionLabel>
          {a.chapterAwards.length ? a.chapterAwards.map((w) => <Winner key={w.id} w={w} place={w.chapter?.name} />) : <Empty icon="award" title="No winners yet" body="Each chapter’s Volunteer of the Month shows here early the next month." />}
          <SectionLabel>District winners</SectionLabel>
          {a.awards.length ? a.awards.map((w) => <Winner key={w.id} w={w} place={w.district?.name} />) : <Empty icon="award" title="No district winners yet" />}
        </>
      ) : null}
      <View style={{ height: space(8) }} />

      <Sheet visible={open} onClose={() => setOpen(false)} title="Nominate someone">
        <View style={{ gap: space(2), marginBottom: space(4) }}>
          {others.map((v) => (
            <SelectCard key={v.userId} title={v.name} selected={pick?.userId === v.userId} onPress={() => setPick(v)} />
          ))}
        </View>
        <Field label="Why?" value={reason} onChangeText={setReason} multiline maxLength={500} placeholder="What did they do this month?" />
        {error ? <Banner tone="error" title={error} /> : null}
        <Button label="Save nomination" disabled={!pick || reason.trim().length < 3} loading={busy} onPress={save} />
      </Sheet>
    </Screen>
  );
}

function Winner({ w, place }: { w: MonthAward; place?: string }) {
  return (
    <Row gap={3} style={{ paddingVertical: space(2), borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <Avatar uri={w.photoUrl} verified={w.verified} name={w.name} size={40} />
      <View style={{ flex: 1 }}>
        <Txt v="bodyLgStrong" color={colors.contrast}>
          {w.name}
        </Txt>
        <Txt v="bodySm" color={colors.mutedForeground}>
          {monthLabel(w.month)}
          {place ? ` · ${place}` : ''}
        </Txt>
      </View>
      <Tag label="Winner" tone="success" />
    </Row>
  );
}
