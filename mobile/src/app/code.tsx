import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Button, Screen, TopBar, Txt, useToast } from '@/components/ui';
import { api, ApiError, Tokens } from '@/lib/api';
import { goHome, useSession } from '@/lib/session';
import { colors, radius, space, text } from '@/lib/theme';

const RESEND_SECONDS = 60;

// Onboarding 3 and 4: enter the emailed code; wrong or expired codes turn the boxes red.
export default function Code() {
  const { email } = useLocalSearchParams<{ email: string }>();
  const { signIn, reload } = useSession();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(RESEND_SECONDS);
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function verify(value = code) {
    if (value.length !== 6) return;
    setBusy(true);
    try {
      const result = await api<{ tokens: Tokens }>('/auth/email/verify', { method: 'POST', body: { email, code: value }, auth: false });
      await signIn(result.tokens);
      await goHome(reload);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    try {
      const r = await api<{ resendAfterSeconds: number }>('/auth/email/request-code', { method: 'POST', body: { email }, auth: false });
      setWait(r.resendAfterSeconds ?? RESEND_SECONDS);
      setCode('');
      setError(null);
      toast('New code sent');
      input.current?.focus();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not send a new code', 'error');
    }
  }

  return (
    <Screen>
      <TopBar title="Check your email" />
      <Txt v="headingMd" color={colors.contrast} style={{ marginTop: space(2) }}>
        Enter the 6-digit code
      </Txt>
      <Txt v="bodyLg" style={{ marginTop: space(1) }}>
        We sent it to{' '}
        <Txt v="bodyLgStrong" color={colors.contrast}>
          {email}
        </Txt>
      </Txt>
      <Pressable onPress={() => input.current?.focus()} style={s.boxes} accessibilityLabel="Code">
        {Array.from({ length: 6 }).map((_, i) => {
          const active = i === Math.min(code.length, 5) && !error;
          return (
            <View
              key={i}
              style={[s.box, active && { borderColor: colors.ring, borderWidth: 2 }, error ? { borderColor: colors.error, backgroundColor: colors.errorLight } : null]}
            >
              <Txt v="headingLg" color={error ? colors.error : colors.contrast}>
                {code[i] ?? ''}
              </Txt>
            </View>
          );
        })}
      </Pressable>
      <TextInput
        ref={input}
        value={code}
        autoFocus
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={6}
        onChangeText={(t) => {
          const v = t.replace(/\D/g, '').slice(0, 6);
          setCode(v);
          setError(null);
          if (v.length === 6) void verify(v);
        }}
        style={s.hidden}
        caretHidden
      />
      {error ? (
        <Txt v="bodyMd" color={colors.error} style={{ marginBottom: space(4) }}>
          {error}
        </Txt>
      ) : null}
      <Button label="Verify" onPress={() => verify()} disabled={code.length !== 6} loading={busy} />
      <View style={{ alignItems: 'center', marginTop: space(5) }}>
        {wait > 0 ? (
          <Txt v="bodyMd" color={colors.mutedForeground}>
            Didn’t get it? Resend in {Math.floor(wait / 60)}:{String(wait % 60).padStart(2, '0')}
          </Txt>
        ) : (
          <Button kind="ghost" label="Send a new code" onPress={resend} />
        )}
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  boxes: { flexDirection: 'row', gap: space(2), marginVertical: space(6) },
  box: {
    flex: 1,
    aspectRatio: 0.85,
    borderWidth: 1,
    borderColor: colors.input,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  hidden: { position: 'absolute', opacity: 0, height: 1, width: 1, ...text.bodyMd },
});
