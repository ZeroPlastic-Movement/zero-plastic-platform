import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './api';
import { secure } from './storage';

// Phone alerts. The API sends through Firebase Cloud Messaging, so the app registers the
// phone's own push token (FCM on Android, APNs on iOS). Until Firebase is set up the token
// call fails quietly and Volunteers still see everything in the in-app list.
const KEY = 'zp.pushToken';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

export async function registerPush(): Promise<void> {
  if (Platform.OS === 'web' || !Device.isDevice) return;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'ZeroPlastic One',
        // eslint-disable-next-line import/namespace
        importance: Notifications.AndroidImportance.HIGH,
        lightColor: '#8BBA35',
      });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return;
    const token = (await Notifications.getDevicePushTokenAsync()).data as string;
    if (!token) return;
    await api('/notifications/push-token', { method: 'POST', body: { token, platform: Platform.OS } });
    await secure.set(KEY, token);
  } catch {
    // No push provider yet, or the phone refused: the in-app list still works.
  }
}

export async function unregisterPush(): Promise<void> {
  const token = await secure.get(KEY);
  if (!token) return;
  await api('/notifications/push-token', { method: 'DELETE', body: { token } }).catch(() => {});
  await secure.remove(KEY);
}
