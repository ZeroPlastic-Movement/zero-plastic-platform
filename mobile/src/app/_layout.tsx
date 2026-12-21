import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter';
import * as Notifications from 'expo-notifications';
import { router, Stack, type ErrorBoundaryProps } from 'expo-router';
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

function NotificationTaps() {
  const { status } = useSession();
  useEffect(() => {
    if (Platform.OS === 'web' || status !== 'signedIn') return;
    const open = (r: Notifications.NotificationResponse | null) => openLink(r?.notification.request.content.data?.link as string | undefined);
    open(Notifications.getLastNotificationResponse());
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [status]);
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
          <NotificationTaps />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
            <Stack.Screen name="(tabs)" options={{ animation: 'none' }} />
            <Stack.Screen name="index" options={{ animation: 'none' }} />
          </Stack>
        </ToastProvider>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
