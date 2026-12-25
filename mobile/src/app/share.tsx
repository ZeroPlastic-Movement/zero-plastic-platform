import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { BottomBar, Button, ErrorState, Field, Icon, Screen, Skeleton, TopBar, Txt, useToast } from '@/components/ui';
import { sharePicture, useSharePicture } from '@/lib/share';
import { colors, radius, space } from '@/lib/theme';
import type { ShareInfo } from '@/lib/types';
import { useApi } from '@/lib/useApi';

const PICTURE_W = 216;

// Share a picture (level, hours, start) on LinkedIn: check the text, then post from LinkedIn.
export default function ShareScreen() {
  const toast = useToast();
  const { card: key } = useLocalSearchParams<{ card?: string }>();
  const info = useApi<ShareInfo>('/users/me/share');
  const card = info.data?.cards.find((c) => c.key === key) ?? info.data?.cards[0];
  const picture = useSharePicture(card);
  const [edited, setEdited] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const text = edited ?? card?.text ?? '';

  async function send() {
    if (!picture.uri) return;
    setBusy(true);
    try {
      await sharePicture(picture.uri, text.trim());
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      footer={
        card && !picture.failed ? (
          <BottomBar>
            {/* Always in view: without this step the post has no text. */}
            <Txt center style={{ marginBottom: space(3) }}>
              We copy your text. Choose LinkedIn, then press and hold in your post and tap Paste.
            </Txt>
            <Button label="Share on LinkedIn" icon={<Icon name="linkedin" size={18} color={colors.primaryForeground} />} loading={busy} disabled={!picture.uri} onPress={send} />
            <Button kind="ghost" label="Save, or share in another app" disabled={!picture.uri || busy} onPress={send} style={{ marginTop: space(1) }} />
          </BottomBar>
        ) : undefined
      }
    >
      <TopBar title={card?.title ?? 'Share your volunteering'} />
      {info.error && !card ? (
        <ErrorState message={info.error.message} onRetry={info.reload} />
      ) : picture.failed ? (
        <ErrorState message="We couldn’t load your picture. Check your internet and try again." onRetry={picture.retry} />
      ) : (
        <>
          <View style={{ alignItems: 'center', marginTop: space(2), marginBottom: space(5) }}>
            {picture.uri ? (
              <Image source={{ uri: picture.uri }} style={{ width: PICTURE_W, height: PICTURE_W * 1.25, borderRadius: radius.md }} contentFit="cover" accessibilityLabel="Your picture" />
            ) : (
              <Skeleton w={PICTURE_W} h={PICTURE_W * 1.25} r={radius.md} />
            )}
          </View>
          {card ? (
            <>
              <Field label="Your post" value={text} onChangeText={setEdited} multiline scrollEnabled maxLength={3000} hint="You can change this text." style={{ height: 210 }} />
              <Button
                kind="ghost"
                small
                label="No LinkedIn app? Post your profile link"
                style={{ marginTop: space(3) }}
                onPress={() => void Linking.openURL(`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(info.data!.profileUrl)}`)}
              />
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}
