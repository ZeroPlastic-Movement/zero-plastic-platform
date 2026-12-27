import * as AppleAuthentication from 'expo-apple-authentication';
import * as Google from 'expo-auth-session/providers/google';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { LegalLinks } from '@/components/LegalLinks';
import { Button, Field, Icon, Screen, TopBar, Txt, useToast } from '@/components/ui';
import { api, ApiError, Tokens } from '@/lib/api';
import { openGoogle } from '@/lib/googleAndroid';
import { goHome, useSession } from '@/lib/session';
import { colors, space } from '@/lib/theme';

WebBrowser.maybeCompleteAuthSession();

type SignInResult = { tokens: Tokens; isNewUser: boolean; needsDetails: boolean };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Google OAuth client ids (not secret) live in app.json "extra.googleClientIds"; store builds
// swap in the lk.zeroplastic Android client (app.config.js).
const googleIds = (Constants.expoConfig?.extra?.googleClientIds ?? {}) as { android?: string; ios?: string; web?: string };
const googleReady = !!(Platform.OS === 'android' ? googleIds.android : Platform.OS === 'ios' ? googleIds.ios : googleIds.web);

// Onboarding 2: Sign in with Apple, Google or a 6-digit email code.
export default function SignIn() {
  const { signIn, reload } = useSession();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'email' | 'apple' | 'google' | null>(null);
  const [appleOk, setAppleOk] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'ios') AppleAuthentication.isAvailableAsync().then(setAppleOk).catch(() => {});
  }, []);

  async function finish(result: SignInResult) {
    await signIn(result.tokens);
    await goHome(reload);
  }

  async function withEmail() {
    const value = email.trim().toLowerCase();
    if (!EMAIL.test(value)) return setError('Enter a valid email address.');
    setError(null);
    setBusy('email');
    try {
      await api('/auth/email/request-code', { method: 'POST', body: { email: value }, auth: false });
      router.push({ pathname: '/code', params: { email: value } });
    } catch (e) {
      // "Wait before asking again" still means a code is on its way.
      if (e instanceof ApiError && e.status === 429 && /wait/i.test(e.message)) {
        router.push({ pathname: '/code', params: { email: value } });
      } else setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function withApple() {
    setBusy('apple');
    try {
      const cred = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      });
      const name = [cred.fullName?.givenName, cred.fullName?.familyName].filter(Boolean).join(' ') || undefined;
      const result = await api<SignInResult>('/auth/apple', { method: 'POST', body: { identityToken: cred.identityToken, name }, auth: false });
      await finish(result);
    } catch (e) {
      if ((e as { code?: string }).code !== 'ERR_REQUEST_CANCELED') toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Screen>
      <TopBar title="Sign in" />
      <Txt v="headingLg" color={colors.contrast} style={{ marginTop: space(4), marginBottom: space(6) }}>
        Sign in or create your account
      </Txt>
      {appleOk && (
        <Button
          kind="outline"
          label="Continue with Apple"
          icon={<Icon name="smartphone" size={18} />}
          onPress={withApple}
          loading={busy === 'apple'}
          style={{ marginBottom: space(3) }}
        />
      )}
      {googleReady && Platform.OS === 'android' ? (
        <AndroidGoogleButton />
      ) : googleReady ? (
        <GoogleButton busy={busy === 'google'} setBusy={(b) => setBusy(b ? 'google' : null)} onDone={finish} />
      ) : (
        <Button
          kind="outline"
          label="Continue with Google"
          icon={<Txt v="bodyLgStrong" color={colors.info}>G</Txt>}
          onPress={() => toast('Google sign-in is coming soon. Please use your email for now.', 'error')}
        />
      )}
      <View style={s.or}>
        <View style={s.line} />
        <Txt v="bodySm" color={colors.mutedForeground}>
          or
        </Txt>
        <View style={s.line} />
      </View>
      <Field
        label="Email"
        placeholder="you@example.com"
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        textContentType="emailAddress"
        value={email}
        onChangeText={(t) => {
          setEmail(t);
          setError(null);
        }}
        onSubmitEditing={withEmail}
        returnKeyType="send"
        error={error}
      />
      <Button label="Continue with email" onPress={withEmail} loading={busy === 'email'} disabled={!email.trim()} />
      <Txt v="bodySm" center color={colors.mutedForeground} style={{ marginTop: space(4) }}>
        By continuing you agree to the Terms of use and Privacy policy.
      </Txt>
      <LegalLinks />
    </Screen>
  );
}

/** Opens Google in the browser; the /oauthredirect screen finishes the sign-in. */
function AndroidGoogleButton() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      kind="outline"
      label="Continue with Google"
      icon={<Txt v="bodyLgStrong" color={colors.info}>G</Txt>}
      loading={busy}
      onPress={() => {
        setBusy(true);
        openGoogle(googleIds.android!)
          .catch(() => toast('Google couldn’t open. Please try again or use your email.', 'error'))
          .finally(() => setBusy(false));
      }}
    />
  );
}

function GoogleButton({ busy, setBusy, onDone }: { busy: boolean; setBusy: (b: boolean) => void; onDone: (r: SignInResult) => Promise<void> }) {
  const toast = useToast();
  const [request, response, prompt] = Google.useIdTokenAuthRequest({
    androidClientId: googleIds.android,
    iosClientId: googleIds.ios,
    webClientId: googleIds.web,
  });
  useEffect(() => {
    if (response?.type !== 'success') {
      if (response) setBusy(false);
      return;
    }
    const idToken = response.params.id_token;
    api<SignInResult>('/auth/google', { method: 'POST', body: { idToken }, auth: false })
      .then(onDone)
      .catch((e: Error) => toast(e.message, 'error'))
      .finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [response]);
  return (
    <Button
      kind="outline"
      label="Continue with Google"
      icon={<Txt v="bodyLgStrong" color={colors.info}>G</Txt>}
      disabled={!request}
      loading={busy}
      onPress={() => {
        setBusy(true);
        prompt().catch(() => setBusy(false));
      }}
    />
  );
}

const s = StyleSheet.create({
  or: { flexDirection: 'row', alignItems: 'center', gap: space(3), marginVertical: space(6) },
  line: { flex: 1, height: 1, backgroundColor: colors.border },
});
