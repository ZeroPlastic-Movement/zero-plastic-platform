import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/** Set once the sign-up step about location has been shown. */
export const LOCATION_ASKED = 'zp.locationAsked';

// Tokens live in the phone's secure store (Keychain / Keystore). The web preview uses localStorage.
export const secure = {
  async get(key: string): Promise<string | null> {
    if (Platform.OS === 'web') return globalThis.localStorage?.getItem(key) ?? null;
    return SecureStore.getItemAsync(key);
  },
  async set(key: string, value: string): Promise<void> {
    if (Platform.OS === 'web') return globalThis.localStorage?.setItem(key, value);
    await SecureStore.setItemAsync(key, value);
  },
  async remove(key: string): Promise<void> {
    if (Platform.OS === 'web') return globalThis.localStorage?.removeItem(key);
    await SecureStore.deleteItemAsync(key);
  },
};
