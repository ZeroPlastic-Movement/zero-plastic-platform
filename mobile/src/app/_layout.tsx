import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter';
import * as Notifications from 'expo-notifications';
import { router, Stack, usePathname, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Button, Empty, ToastProvider } from '@/components/ui';
import { openLink } from '@/lib/links';
import { SessionProvider, useSession } from '@/lib/session';
import { colors } from '@/lib/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

// A screen that fails to draw shows this instead of closing the app.
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: colors.background }}>
      <Empty
        icon="alert-triangle"
        title="Something went wrong"
        body="This screen couldn't open. Try again, or go back to Home."
        action={
          <View style={{ gap: 12, alignSelf: 'stretch' }}>
            <Button label="Try again" onPress={() => void retry()} />
            <Button kind="outline" label="Go to Home" onPress={() => router.replace('/')} />
          </View>
        }
      />
    </View>
  );
}

/**
 * Opens what a tapped phone alert is about, whether the app was closed or in the background.
 * After a cold start the first screen ("/") still has to send the Volunteer Home, which would
 * replace a screen opened too early, so the tap waits until that is done. Back then goes to Home.
 */
function NotificationTaps() {
  const { status } = useSession();
  const pathname = usePathname();
  const tap = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!tap || status === 'loading' || status === 'offline') return;
    if (status === 'signedIn' && pathname === '/') return;
    // Cleared first, so the same tap never opens twice (e.g. after signing in again).
    Notifications.clearLastNotificationResponse();
    if (status !== 'signedIn') return;
    const link = tap.notification.request.content.data?.link;
    openLink(typeof link === 'string' ? link : 'notifications');
  }, [tap, status, pathname]);
  return null;
}

export default function RootLayout() {
  const [loaded] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  useEffect(() => {
    if (loaded) SplashScreen.hideAsync().catch(() => {});
  }, [loaded]);
  if (!loaded) return null;
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <ToastProvider>
          <StatusBar style="dark" />
          {Platform.OS !== 'web' && <NotificationTaps />}
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
            <Stack.Screen name="(tabs)" options={{ animation: 'none' }} />
            <Stack.Screen name="index" options={{ animation: 'none' }} />
          </Stack>
        </ToastProvider>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
