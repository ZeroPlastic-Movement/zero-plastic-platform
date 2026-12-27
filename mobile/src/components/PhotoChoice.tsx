import { useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { Button, Icon, Txt } from '@/components/ui';
import { api, uploadPhoto } from '@/lib/api';
import { pickPhotos } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { colors, space } from '@/lib/theme';

/**
 * Choose or take a profile photo, and save it at once. Cancelling changes nothing, and a problem is shown
 * here (a toast would be hidden behind a pop-up). `onBusy` lets the pop-up stay open while it saves.
 */
export function PhotoChoice({ busy, onBusy, onSaved }: { busy: boolean; onBusy: (busy: boolean) => void; onSaved: () => Promise<void> | void }) {
  const { reload } = useSession();
  const [error, setError] = useState<string | null>(null);
  const [from, setFrom] = useState<'library' | 'camera'>('library');

  function fail(message: string) {
    setError(message);
    AccessibilityInfo.announceForAccessibility(message);
  }

  async function add(camera: boolean) {
    setError(null);
    setFrom(camera ? 'camera' : 'library');
    onBusy(true);
    try {
      const [p] = await pickPhotos({ square: true, camera, onDenied: () => fail('The camera is off for this app. Choose a photo, or allow the camera in your phone’s settings.') });
      if (!p) return;
      const imageUrl = await uploadPhoto(p.uri, 'profile-photos', p.mimeType);
      await api('/users/me', { method: 'PATCH', body: { imageUrl } });
      await reload();
      await onSaved();
    } catch {
      fail('We couldn’t save your photo. Check your internet and try again.');
    } finally {
      onBusy(false);
    }
  }

  return (
    <View style={{ gap: space(2) }}>
      {error ? (
        <Txt v="bodySm" center color={colors.error}>
          {error}
        </Txt>
      ) : null}
      <Button label="Choose a photo" icon={<Icon name="image" size={18} color={colors.primaryForeground} />} loading={busy && from === 'library'} disabled={busy} onPress={() => void add(false)} />
      <Button kind="outline" label="Take a photo" icon={<Icon name="camera" size={18} />} loading={busy && from === 'camera'} disabled={busy} onPress={() => void add(true)} />
    </View>
  );
}
