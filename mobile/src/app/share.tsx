import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { BottomBar, Button, ErrorState, Icon, Screen, Skeleton, TopBar, Txt, useToast } from '@/components/ui';
import { sharePicture, useSharePicture } from '@/lib/share';
import { colors, radius, space } from '@/lib/theme';
import type { ShareInfo } from '@/lib/types';
import { useApi } from '@/lib/useApi';

// Share a picture (level, hours, start) in any app the Volunteer picks. They write their own caption there.
export default function ShareScreen() {
  const toast = useToast();
  const { width, height } = useWindowDimensions();
  const { card: key } = useLocalSearchParams<{ card?: string }>();
  const info = useApi<ShareInfo>('/users/me/share');
  const card = info.data?.cards.find((c) => c.key === key) ?? info.data?.cards[0];
  const picture = useSharePicture(card);
  const [busy, setBusy] = useState(false);
  const pictureW = Math.min(340, width - space(8), height * 0.42);

  async function send() {
    if (!picture.uri) return;
    setBusy(true);
    try {
      await sharePicture(picture.uri);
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
            <Txt center style={{ marginBottom: space(3) }}>
              Share it on Instagram, Facebook, LinkedIn or any other app, and add your own caption there.
            </Txt>
            <Button label="Share my picture" icon={<Icon name="share-2" size={18} color={colors.primaryForeground} />} loading={busy} disabled={!picture.uri} onPress={send} />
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
        <View style={{ alignItems: 'center', marginTop: space(2), marginBottom: space(5) }}>
          {picture.uri ? (
            <Image source={{ uri: picture.uri }} style={{ width: pictureW, height: pictureW * 1.25, borderRadius: radius.md }} contentFit="cover" accessibilityLabel="Your picture" />
          ) : (
            <Skeleton w={pictureW} h={pictureW * 1.25} r={radius.md} />
          )}
        </View>
      )}
    </Screen>
  );
}
