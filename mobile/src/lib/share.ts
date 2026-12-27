import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { api, API_URL, ApiError, freshAccessToken } from './api';
import type { ShareCard } from './types';

/** `askPhoto`: the picture with an empty place for the photo, for someone who has none yet. */
type Drawn = ShareCard & { askPhoto?: boolean };

export const askPhotoCard = (card: ShareCard): Drawn => ({ ...card, version: `${card.version}-ask`, askPhoto: true });

/** The pop-up of this level was shown. */
export function markShareSeen(level: string) {
  void api('/users/me/share/seen', { method: 'POST', body: { level } }).catch(() => {});
}

const running = new Map<string, Promise<string>>();

/** The picture as a file on the phone. Kept until its version changes. */
function pictureUri(card: Drawn): Promise<string> {
  const id = `${card.key}-${card.version}`;
  const known = running.get(id);
  if (known) return known;
  const job = fetchPicture(card).catch((e) => {
    running.delete(id);
    throw e;
  });
  running.set(id, job);
  return job;
}

async function fetchPicture(card: Drawn): Promise<string> {
  const url = `${API_URL}/users/me/share/${card.key}/picture${card.askPhoto ? '?ask=photo' : ''}`;
  if (Platform.OS !== 'web') {
    const dir = new Directory(Paths.cache, 'share', card.version);
    // The name people see if they save or send the file.
    const file = new File(dir, `ZeroPlastic-${card.key}.jpg`);
    if (file.exists && file.size) return file.uri;
    if (!dir.exists) dir.create({ intermediates: true });
    const token = await freshAccessToken();
    return (await File.downloadFileAsync(url, file, { headers: token ? { Authorization: `Bearer ${token}` } : {}, idempotent: true })).uri;
  }
  const token = await freshAccessToken();
  const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new ApiError('We couldn’t load the picture. Please try again.', res.status);
  return URL.createObjectURL(await res.blob());
}

/** Loads the picture of a card. `card` may be undefined while the list is loading. */
export function useSharePicture(card: Drawn | undefined) {
  const id = card ? `${card.key}-${card.version}` : null;
  const [state, setState] = useState<{ id: string | null; uri: string | null; failed: boolean }>({ id, uri: null, failed: false });
  if (state.id !== id) setState({ id, uri: null, failed: false });

  const load = useCallback(() => {
    if (!card) return;
    pictureUri(card).then(
      (uri) => setState((s) => (s.id === id ? { id, uri, failed: false } : s)),
      () => setState((s) => (s.id === id ? { id, uri: null, failed: true } : s)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(load, [load]);

  const retry = () => {
    setState({ id, uri: null, failed: false });
    load();
  };
  return { uri: state.uri, failed: state.failed, retry };
}

/** Opens the phone's share menu with the picture. The Volunteer picks the app and writes the caption there. */
export async function sharePicture(uri: string): Promise<void> {
  if (Platform.OS === 'web') {
    globalThis.open?.(uri, '_blank');
    return;
  }
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available on this phone.');
  await Sharing.shareAsync(uri, { mimeType: 'image/jpeg', UTI: 'public.jpeg', dialogTitle: 'Share your picture' });
}
