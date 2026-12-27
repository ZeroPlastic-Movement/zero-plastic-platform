import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Banner, BottomBar, Button, Card, Empty, ErrorState, Field, ListSkeleton, Row, Screen, Sheet, Tag, TopBar, Txt, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { openPdf } from '@/lib/download';
import { checkers, withoutClub } from '@/lib/club';
import { shortDate } from '@/lib/format';
import { useSession } from '@/lib/session';
import { colors, space } from '@/lib/theme';
import type { Letters } from '@/lib/types';
import { useApi } from '@/lib/useApi';

// Recommendation letters: who can ask, the Volunteer's requests and the signed PDF once a leader approves.
export default function LettersScreen() {
  const toast = useToast();
  const { club } = useSession();
  const who = checkers(club);
  const data = useApi<Letters>('/users/me/letters');
  const [asking, setAsking] = useState(false);
  const [purpose, setPurpose] = useState('');
  const [addressedTo, setAddressedTo] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const d = data.data;

  async function request() {
    setBusy(true);
    setError(null);
    try {
      await api('/users/me/letters', { method: 'POST', body: { purpose: purpose.trim(), addressedTo: addressedTo.trim(), note: note.trim() } });
      setAsking(false);
      setPurpose('');
      setAddressedTo('');
      setNote('');
      toast(`Request sent to ${who}`);
      data.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      onRefresh={data.refresh}
      footer={
        d?.canAsk ? (
          <BottomBar>
            <Button label="Ask for a letter" onPress={() => (d.needsStudentVerification ? router.push('/verify-student') : setAsking(true))} />
          </BottomBar>
        ) : undefined
      }
    >
      <TopBar title="Recommendation letters" />
      {data.loading ? (
        <ListSkeleton rows={3} />
      ) : data.error ? (
        <ErrorState message={data.error.message} onRetry={data.reload} />
      ) : d ? (
        <>
          <Card style={{ marginBottom: space(4) }}>
            <Txt>
              {withoutClub(club) ? 'Our team' : 'Your club’s leaders'} can sign a letter about your volunteering, for a job, a university or a scholarship. You can ask once you have {d.minPoints} points and {d.minProjects} projects attended.
            </Txt>
          </Card>
          {d.needsStudentVerification ? (
            <View style={{ marginBottom: space(3) }}>
              <Banner tone="warning" title="Verify your student profile first" body="To ask for or download a letter, verify that you study at your university: with your university email or student ID number." />
              <Button kind="outline" small label="Verify student profile" onPress={() => router.push('/verify-student')} />
            </View>
          ) : null}
          {d.waiting ? <Banner tone="info" title={`Your request is with ${who}`} body="You can ask for another letter once they answer." /> : null}
          {!d.canAsk && !d.waiting && d.missing.length ? <Banner tone="warning" title="Not yet" body={`You still need: ${d.missing.join(', ')}.`} /> : null}
          {d.letters.length === 0 ? (
            <Empty icon="file-text" title="No letters yet" body="Letters you ask for show here." />
          ) : (
            <View style={{ gap: space(3), marginTop: space(2) }}>
              {d.letters.map((l) => (
                <Card key={l.id} tone="white" style={{ borderWidth: 1, borderColor: colors.border }}>
                  <Row gap={2} style={{ marginBottom: space(2) }}>
                    <Tag label={l.status === 'WAITING' ? 'Waiting' : l.status === 'APPROVED' ? 'Ready' : 'Not approved'} tone={l.status === 'WAITING' ? 'amber' : l.status === 'APPROVED' ? 'success' : 'error'} />
                  </Row>
                  <Txt v="headingSm" color={colors.contrast}>
                    {l.purpose}
                  </Txt>
                  <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: space(1) }}>
                    Asked {shortDate(l.createdAt)}
                    {l.addressedTo ? ` · To ${l.addressedTo}` : ''}
                    {l.signerName ? ` · Signed by ${l.signerName}${l.signerTitle ? `, ${l.signerTitle}` : ''}` : ''}
                  </Txt>
                  {l.status === 'REJECTED' && l.rejectReason ? <Txt style={{ marginTop: space(2) }}>Reason: {l.rejectReason}</Txt> : null}
                  {l.pdfReady ? (
                    <Button
                      kind="outline"
                      small
                      label="Download letter (PDF)"
                      style={{ marginTop: space(3) }}
                      onPress={() =>
                        d.needsStudentVerification
                          ? router.push('/verify-student')
                          : openPdf(`/users/me/letters/${l.id}/pdf`, `ZeroPlastic-letter-${l.number ?? l.id.slice(0, 6)}.pdf`).catch((e: Error) => toast(e.message, 'error'))}
                    />
                  ) : null}
                </Card>
              ))}
            </View>
          )}
        </>
      ) : null}

      <Sheet visible={asking} onClose={() => setAsking(false)} title="Ask for a letter">
        <Field label="What is it for?" value={purpose} onChangeText={setPurpose} maxLength={200} placeholder="e.g. Master’s application" />
        <Field label="Addressed to" optional value={addressedTo} onChangeText={setAddressedTo} maxLength={200} placeholder="e.g. Admissions Office, University of Colombo" />
        <Field label={withoutClub(club) ? 'Note to our team' : 'Note to your leaders'} optional value={note} onChangeText={setNote} multiline maxLength={1000} />
        {error ? <Banner tone="error" title={error} /> : null}
        <Button label="Send request" disabled={purpose.trim().length < 3} loading={busy} onPress={request} />
      </Sheet>
    </Screen>
  );
}
