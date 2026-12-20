import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { API_URL, ApiError, freshAccessToken } from './api';

/** Downloads a signed-in PDF (certificate, letters) and opens the phone's share / save sheet. */
export async function openPdf(path: string, filename: string): Promise<void> {
  const token = await freshAccessToken();
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  if (Platform.OS === 'web') {
    const res = await fetch(`${API_URL}${path}`, { headers });
    if (!res.ok) throw new ApiError('Could not download the file', res.status);
    const url = URL.createObjectURL(await res.blob());
    globalThis.open?.(url, '_blank');
    return;
  }
  const dir = new Directory(Paths.cache, 'downloads');
  if (!dir.exists) dir.create();
  const file = await File.downloadFileAsync(`${API_URL}${path}`, new File(dir, filename), { headers, idempotent: true });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: filename });
  }
}
