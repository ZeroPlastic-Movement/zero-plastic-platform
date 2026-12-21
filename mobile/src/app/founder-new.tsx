import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Banner, BottomBar, Button, Field, Icon, Screen, SelectCard, TopBar, Txt, useToast } from '@/components/ui';
import { api, ApiError, uploadFile } from '@/lib/api';
import { pickPhotos, Picked } from '@/lib/photos';
import { colors, radius, space } from '@/lib/theme';

const MAX_PHOTOS = 5;

// Write to the Founder: complaint or suggestion, subject, message and up to 5 photos.
export default function FounderNew() {
  const toast = useToast();
  const [kind, setKind] = useState<'COMPLAINT' | 'SUGGESTION' | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = !!kind && subject.trim().length >= 3 && body.trim().length >= 5;

  async function addPhotos(camera: boolean) {
    const picked = await pickPhotos({ max: MAX_PHOTOS - photos.length, camera });
    setPhotos((p) => [...p, ...picked].slice(0, MAX_PHOTOS));
  }

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const attachments = [];
      for (const [i, p] of photos.entries()) {
        const { key } = await uploadFile(p.uri, 'founder-inbox', p.mimeType);
        attachments.push({ key, name: `photo-${i + 1}.${key.split('.').pop()}` });
      }
      await api('/users/me/founder-messages', { method: 'POST', body: { kind, subject: subject.trim(), body: body.trim(), attachments } });
      toast('Sent to the Founder');
      router.back();
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : 'Could not send. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      footer={
        <BottomBar>
          <Button label="Send to the Founder" disabled={!ready} loading={busy} onPress={send} />
        </BottomBar>
      }
    >
      <TopBar title="Write to the Founder" />
      <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginBottom: space(2) }}>
        Is this a complaint or a suggestion?
      </Txt>
      <View style={{ gap: space(2), marginBottom: space(4) }}>
        <SelectCard icon="alert-circle" title="Complaint" subtitle="Something went wrong or someone treated you unfairly" selected={kind === 'COMPLAINT'} onPress={() => setKind('COMPLAINT')} />
        <SelectCard icon="zap" title="Suggestion" subtitle="An idea to make Zero Plastic better" selected={kind === 'SUGGESTION'} onPress={() => setKind('SUGGESTION')} />
      </View>
      <Field label="Subject" value={subject} onChangeText={setSubject} maxLength={150} placeholder="In a few words" />
      <Field label="Message" value={body} onChangeText={setBody} multiline maxLength={5000} placeholder="Tell the Founder what happened or what you suggest" style={{ minHeight: 140, textAlignVertical: 'top' }} />

      <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginBottom: space(2) }}>
        Photos (optional, {photos.length}/{MAX_PHOTOS})
      </Txt>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
        {photos.map((p, i) => (
          <View key={i}>
            <Image source={{ uri: p.uri }} style={{ width: 88, height: 88, borderRadius: radius.md, backgroundColor: colors.card }} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Remove photo"
              onPress={() => setPhotos((ps) => ps.filter((_, j) => j !== i))}
              style={{ position: 'absolute', top: 4, right: 4, backgroundColor: colors.surface, borderRadius: 12, padding: 2 }}
            >
              <Icon name="x" size={16} />
            </Pressable>
          </View>
        ))}
        {photos.length < MAX_PHOTOS && (
          <>
            <PhotoButton icon="image" label="Add" onPress={() => addPhotos(false)} />
            <PhotoButton icon="camera" label="Camera" onPress={() => addPhotos(true)} />
          </>
        )}
      </ScrollView>
      <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: space(2), marginBottom: space(4) }}>
        Only the Founder can see this message and its photos.
      </Txt>
      {error ? <Banner tone="error" title={error} /> : null}
    </Screen>
  );
}

function PhotoButton({ icon, label, onPress }: { icon: 'image' | 'camera'; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{ width: 88, height: 88, borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.mutedForeground, alignItems: 'center', justifyContent: 'center', gap: 4 }}
    >
      <Icon name={icon} size={22} />
      <Txt v="bodySm" color={colors.contrast}>
        {label}
      </Txt>
    </Pressable>
  );
}
