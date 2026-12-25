import * as Linking from 'expo-linking';
import { Platform } from 'react-native';

/**
 * Android may close the app while Google sign-in is open in the browser. When Google returns, the
 * app restarts with its old start link and the new one arrives before the app can listen for it,
 * so it is picked up here.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  if (!initial || Platform.OS !== 'android') return path;
  const latest = Linking.getLinkingURL();
  return latest?.includes(':/oauthredirect?') ? latest : path;
}
