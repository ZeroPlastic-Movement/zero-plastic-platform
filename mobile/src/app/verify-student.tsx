import { useState } from 'react';
import { View } from 'react-native';
import { Banner, Button, Card, ErrorState, Field, ListSkeleton, Screen, Tag, TopBar, Txt, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { shortDate } from '@/lib/format';
import { useSession } from '@/lib/session';
import { colors, space } from '@/lib/theme';
import type { StudentVerification } from '@/lib/types';
import { useApi } from '@/lib/useApi';

type Step = 'pick' | 'email' | 'code' | 'id';

// Verified student profile (university chapters). Not needed to take part: it unlocks the
// certificate and recommendation letters. A university email code verifies at once; a student ID
// goes to the club's leaders to check.
export default function VerifyStudent() {
  const toast = useToast();
  const { reload } = useSession();
  const data = useApi<StudentVerification>('/clubs/me/student-verification');
  const [step, setStep] = useState<Step>('pick');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [studentId, setStudentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const d = data.data;

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const sendCode = () =>
    run(async () => {
      await api('/clubs/me/student-verification/email', { method: 'POST', body: { email: email.trim() } });
      setCode('');
      setStep('code');
      toast('Code sent. Check your university inbox');
    });

  const confirmCode = () =>
    run(async () => {
      await api('/clubs/me/student-verification/email/confirm', { method: 'POST', body: { code } });
      toast('Your student profile is verified');
      setStep('pick');
      data.reload();
      void reload(); // the tick on the profile picture
    });

  const sendId = () =>
    run(async () => {
      await api('/clubs/me/student-verification/student-id', { method: 'POST', body: { studentId: studentId.trim() } });
      toast('Sent to your club’s leaders');
      setStep('pick');
      data.reload();
    });

  return (
    <Screen onRefresh={data.refresh}>
      <TopBar title="Student profile" onBack={step === 'pick' ? undefined : () => { setStep('pick'); setError(null); }} />
      {data.loading ? (
        <ListSkeleton rows={3} />
      ) : data.error ? (
        <ErrorState message={data.error.message} onRetry={data.reload} />
      ) : !d || d.status === 'NOT_NEEDED' ? (
        <Banner tone="info" title="Nothing to verify" body="Only Volunteers in a university club verify a student profile." />
      ) : d.status === 'VERIFIED' ? (
        <Card>
          <Tag label="Verified student" tone="brand" />
          <Txt v="headingSm" color={colors.contrast} style={{ marginTop: space(3) }}>
            {d.university ?? d.clubName}
          </Txt>
          <Txt style={{ marginTop: space(1) }}>
            {d.method === 'UNIVERSITY_EMAIL' && d.universityEmail
              ? `Verified with ${d.universityEmail}`
              : `Verified by ${d.clubName}${d.studentId ? ` · Student ID ${d.studentId}` : ''}`}
            {d.verifiedAt ? ` on ${shortDate(d.verifiedAt)}` : ''}.
          </Txt>
          <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: space(2) }}>
            You can download your certificate and ask for recommendation letters.
          </Txt>
        </Card>
      ) : step === 'email' || step === 'code' ? (
        <View>
          <Txt style={{ marginBottom: space(4) }}>
            {step === 'email'
              ? `Enter your ${d.university ?? 'university'} email. We’ll send it a 6-digit code.`
              : `Enter the 6-digit code we sent to ${email.trim().toLowerCase()}. It expires in 10 minutes.`}
          </Txt>
          {step === 'email' ? (
            <Field
              label="University email"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={`you@${d.emailDomains[0] ?? 'university.ac.lk'}`}
              hint={`Must end in ${d.emailDomains.map((x) => `@${x}`).join(' or ')}`}
            />
          ) : (
            <Field
              label="Code"
              value={code}
              onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              maxLength={6}
            />
          )}
          {error ? <Banner tone="error" title={error} /> : null}
          {step === 'email' ? (
            <Button label="Send code" loading={busy} disabled={!email.includes('@')} onPress={sendCode} />
          ) : (
            <>
              <Button label="Verify" loading={busy} disabled={code.length !== 6} onPress={confirmCode} />
              <Button kind="ghost" label="Send a new code" disabled={busy} onPress={sendCode} />
            </>
          )}
        </View>
      ) : step === 'id' ? (
        <View>
          <Txt style={{ marginBottom: space(4) }}>
            Enter your student ID number as it is on your student card. {d.clubName}’s leaders check it and verify you.
          </Txt>
          <Field label="Student ID number" value={studentId} onChangeText={setStudentId} autoCapitalize="characters" autoCorrect={false} maxLength={40} placeholder="e.g. E/19/001" />
          {error ? <Banner tone="error" title={error} /> : null}
          <Button label="Send to leaders" loading={busy} disabled={studentId.trim().length < 2} onPress={sendId} />
        </View>
      ) : (
        <View>
          {d.status === 'WAITING' ? (
            <Banner
              tone="info"
              title="Your student ID is with your leaders"
              body={`${d.clubName}’s leaders will check ${d.studentId ?? 'it'}${d.askedAt ? ` (sent ${shortDate(d.askedAt)})` : ''}. ${d.emailDomains.length ? 'To verify now, use your university email.' : ''}`}
            />
          ) : d.status === 'REJECTED' ? (
            <Banner tone="warning" title="Your student profile isn’t verified" body={d.reason ? `Reason: ${d.reason}` : 'Please try again.'} />
          ) : null}
          <Card style={{ marginBottom: space(4) }}>
            <Txt>
              You can join projects without this. To download your certificate or ask for recommendation letters, verify that you study at {d.university ?? 'your university'}.
            </Txt>
          </Card>
          {d.emailDomains.length ? (
            <Card tone="white" style={{ borderWidth: 1, borderColor: colors.border, marginBottom: space(3) }}>
              <Txt v="headingSm" color={colors.contrast}>
                With your university email
              </Txt>
              <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: space(1), marginBottom: space(3) }}>
                Fastest: verified as soon as you enter the code. {d.emailDomains.map((x) => `@${x}`).join(', ')}
              </Txt>
              <Button label="Use university email" onPress={() => { setError(null); setStep('email'); }} />
            </Card>
          ) : null}
          <Card tone="white" style={{ borderWidth: 1, borderColor: colors.border }}>
            <Txt v="headingSm" color={colors.contrast}>
              With your student ID
            </Txt>
            <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: space(1), marginBottom: space(3) }}>
              No university email? Your club’s leaders check your student ID number.
            </Txt>
            <Button kind={d.emailDomains.length ? 'outline' : 'primary'} label={d.status === 'WAITING' ? 'Send a different student ID' : 'Use student ID'} onPress={() => { setError(null); setStep('id'); }} />
          </Card>
        </View>
      )}
    </Screen>
  );
}
