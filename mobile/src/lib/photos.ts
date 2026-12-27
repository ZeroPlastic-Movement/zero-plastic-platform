import * as ImagePicker from 'expo-image-picker';

export type Picked = { uri: string; mimeType: string };

/** Lets the Volunteer pick photos from the library (or take one with the camera). */
export async function pickPhotos(opts: { square?: boolean; max?: number; camera?: boolean; onDenied?: () => void } = {}): Promise<Picked[]> {
  const base: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: 0.7,
    allowsEditing: !!opts.square,
    aspect: opts.square ? [1, 1] : undefined,
    allowsMultipleSelection: (opts.max ?? 1) > 1,
    selectionLimit: opts.max ?? 1,
  };
  if (opts.camera) {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      opts.onDenied?.();
      return [];
    }
  }
  const res = opts.camera ? await ImagePicker.launchCameraAsync(base) : await ImagePicker.launchImageLibraryAsync(base);
  if (res.canceled) return [];
  return res.assets.map((a) => ({ uri: a.uri, mimeType: a.mimeType ?? 'image/jpeg' }));
}
