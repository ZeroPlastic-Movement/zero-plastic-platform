import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { Button, Icon, Row, SectionLabel, Skeleton, Txt } from '@/components/ui';
import { askPhotoCard, useSharePicture } from '@/lib/share';
import { colors, radius, space } from '@/lib/theme';
import type { ShareCard, ShareInfo } from '@/lib/types';

const W = 148;

function Thumb({ card }: { card: ShareCard }) {
  const { uri, failed } = useSharePicture(card);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={card.title}
      onPress={() => router.push({ pathname: '/share', params: { card: card.key } })}
      style={({ pressed }) => [{ width: W }, pressed && { opacity: 0.8 }]}
    >
      {uri ? (
        <Image source={{ uri }} style={{ width: W, height: W * 1.25, borderRadius: radius.md }} contentFit="cover" />
      ) : failed ? (
        <View style={{ width: W, height: W * 1.25, borderRadius: radius.md, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="image" size={28} color={colors.mutedForeground} />
        </View>
      ) : (
        <Skeleton w={W} h={W * 1.25} r={radius.md} />
      )}
      <Row gap={2} style={{ marginTop: space(2) }}>
        <Icon name="share-2" size={15} />
        <Txt v="bodyMdStrong" color={colors.contrast} style={{ flex: 1 }}>
          {card.label}
        </Txt>
      </Row>
    </Pressable>
  );
}

/** Without a photo: the picture waits for one. */
function AddPhoto({ card, onPress }: { card: ShareCard; onPress: () => void }) {
  const { uri, failed } = useSharePicture(askPhotoCard(card));
  return (
    <>
      <SectionLabel>Share your volunteering</SectionLabel>
      <Row gap={4}>
        {failed ? null : (
          <Pressable onPress={onPress} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {uri ? <Image source={{ uri }} style={{ width: W, height: W * 1.25, borderRadius: radius.md }} contentFit="cover" /> : <Skeleton w={W} h={W * 1.25} r={radius.md} />}
          </Pressable>
        )}
        <View style={{ flex: 1, gap: space(3) }}>
          <Txt v="bodyLgStrong" color={colors.contrast}>
            Add your photo to finish your picture
          </Txt>
          <Button kind="outline" label="Add photo" icon={<Icon name="camera" size={18} />} onPress={onPress} />
        </View>
      </Row>
    </>
  );
}

/** Profile tab: the pictures a Volunteer can open and share at any time. */
export function ShareCards({ share, onAddPhoto }: { share: ShareInfo; onAddPhoto: () => void }) {
  if (share.addPhoto) return <AddPhoto card={share.cards[0]} onPress={onAddPhoto} />;
  return (
    <>
      <SectionLabel>Share your volunteering</SectionLabel>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space(4) }} contentContainerStyle={{ paddingHorizontal: space(4), gap: space(3) }}>
        {share.cards.map((c) => (
          <Thumb key={c.key} card={c} />
        ))}
      </ScrollView>
    </>
  );
}
