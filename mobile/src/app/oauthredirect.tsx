import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Button, Empty, Txt } from '@/components/ui';
import { api, Tokens } from '@/lib/api';
import { finishGoogle, GoogleReturn } from '@/lib/googleAndroid';
import { goHome, useSession } from '@/lib/session';
import { colors, space } from '@/lib/theme';

// Android only: Google returns here after the Volunteer picks an account.
export default function GoogleRedirect() {
  const params = useLocalSearchParams<GoogleReturn>();
  const { status, signIn, reload } = useSession();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    // After a restart the saved session loads first, so it can't undo this sign-in.
    if (status === 'loading' || started.current) return;
    started.current = true;
    (async () => {
      try {
        const idToken = await finishGoogle(params);
        if (idToken) {
          const result = await api<{ tokens: Tokens }>('/auth/google', { method: 'POST', body: { idToken }, auth: false });
          await signIn(result.tokens);
          await goHome(reload);
        } else if (status === 'signedIn') await goHome(reload);
        else backToSignIn();
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [status, params, signIn, reload]);

  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: space(6), backgroundColor: colors.background }}>
      {error ? (
        <Empty icon="alert-triangle" title="We couldn’t sign you in" body={error} action={<Button label="Back to sign in" onPress={backToSignIn} />} />
      ) : (
        <>
          <ActivityIndicator size="large" color={colors.contrast} />
          <Txt center style={{ marginTop: space(4) }}>
            Signing you in…
          </Txt>
        </>
      )}
    </View>
  );
}

function backToSignIn() {
  // Goes back to the open sign-in screen, or opens it when Android had closed the app.
  router.dismissTo('/sign-in');
}
