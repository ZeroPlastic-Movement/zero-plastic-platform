import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Banner, Button, Field, Screen, TopBar, Txt, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { emailAsked, useSession } from '@/lib/session';
import { colors, space } from '@/lib/theme';
import type { Me } from '@/lib/types';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_SECONDS = 60;

// Signed in with Apple's "Hide My Email": asks for the normal email and confirms it with a code.
// Always optional: Apple refuses apps that require an email after Sign in with Apple.
export default function AddEmail() {
  const { me, reload, signOut } = useSession();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [taken, setTaken] = useState(false);
  const [wait, setWait] = useState(0);
  const address = email.trim().toLowerCase();

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

  function notNow() {
    if (me) void emailAsked.set(me.id);
    leave();
  }

  async function sendCode() {
    if (!EMAIL.test(address)) return setError('Enter a valid email address.');
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ resendAfterSeconds: number }>('/users/me/email/request-code', { method: 'POST', body: { email: address } });
      setWait(r.resendAfterSeconds ?? RESEND_SECONDS);
      setCode('');
      setStep('code');
    } catch (e) {
      // "Wait before asking again" still means a code is on its way.
      if (step === 'email' && e instanceof ApiError && e.status === 429 && /wait/i.test(e.message)) {
        setWait(RESEND_SECONDS);
        setStep('code');
      } else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirm(value = code) {
    if (value.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api<Me>('/users/me/email/verify', { method: 'POST', body: { email: address, code: value } });
      await reload();
      toast('Email added');
      leave();
    } catch (e) {
      setTaken(e instanceof ApiError && e.status === 409);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function otherEmail() {
    setStep('email');
    setCode('');
    setError(null);
    setTaken(false);
  }

  return (
    <Screen>
      <TopBar title="Your email" onBack={step === 'code' ? otherEmail : notNow} />
      {step === 'email' ? (
        <>
          <Txt v="headingMd" color={colors.contrast} style={{ marginTop: space(2) }}>
            What’s your usual email?
          </Txt>
          <Txt style={{ marginTop: space(2), marginBottom: space(5) }}>
            Apple gave us a hidden address instead of your own. With your usual email we can find your points from the old app, and you can also sign in on a phone without Apple.
          </Txt>
          <Field
            label="Email"
            optional
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            value={email}
            onChangeText={(t) => {
              setEmail(t);
              setError(null);
            }}
            onSubmitEditing={sendCode}
            returnKeyType="send"
            error={error}
            hint="We’ll send it a 6-digit code. It never shows on your public profile."
          />
          <Button label="Send code" onPress={sendCode} loading={busy} disabled={!address} />
          <Button kind="ghost" label="Not now" onPress={notNow} />
        </>
      ) : (
        <>
          <Txt style={{ marginTop: space(2), marginBottom: space(5) }}>
            Enter the 6-digit code we sent to{' '}
            <Txt v="bodyMdStrong" color={colors.contrast}>
              {address}
            </Txt>
            . It expires in 10 minutes.
          </Txt>
          <Field
            label="Code"
            autoFocus
            value={code}
            onChangeText={(t) => {
              const v = t.replace(/\D/g, '').slice(0, 6);
              setCode(v);
              setError(null);
              if (v.length === 6) void confirm(v);
            }}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            maxLength={6}
          />
          {error ? (
            <View style={{ marginBottom: space(4) }}>
              <Banner tone="error" title={error} />
            </View>
          ) : null}
          {taken ? (
            <View>
              {me?.detailsCompleted ? null : <Button label="Log out" onPress={() => void signOut()} />}
              <Button kind="ghost" label="Use another email" onPress={otherEmail} />
            </View>
          ) : (
            <View>
              <Button label="Confirm" onPress={() => confirm()} loading={busy} disabled={code.length !== 6} />
              <Button kind="ghost" label={wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'} disabled={wait > 0} onPress={sendCode} />
            </View>
          )}
        </>
      )}
    </Screen>
  );
}
