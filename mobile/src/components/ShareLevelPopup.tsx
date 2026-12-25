import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Button, H, Icon, Txt } from '@/components/ui';
import { useSharePicture } from '@/lib/share';
import { colors, radius, space } from '@/lib/theme';
import type { ShareInfo } from '@/lib/types';

const CONFETTI_COLORS = [colors.primary, colors.celebrate, colors.brandAccent, colors.gradientStart, colors.white];
/** Fixed places, so every phone shows the same. In percent of the screen. */
const CONFETTI = Array.from({ length: 34 }, (_, i) => ({
  left: (i * 37 + 5) % 100,
  top: (i * 23 + 3) % 100,
  size: 7 + ((i * 13) % 7),
  turn: (i * 53) % 180,
  color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
  round: i % 3 === 1,
}));

// Shown once at first sign-in and at each new level: the Volunteer's picture, ready to share.
// It waits for the picture. When that can't be loaded, `fallback` shows and it tries again on the next open.
export function ShareLevelPopup({ share, fallback, onClose }: { share: ShareInfo; fallback?: ReactNode; onClose: (level: string, shareNow: boolean) => void }) {
  const card = share.cards[0];
  const { uri, failed } = useSharePicture(card);
  const { width, height } = useWindowDimensions();
  const popup = share.popup;
  if (failed) return <>{fallback}</>;
  if (!popup || !uri) return null;
  const pictureW = Math.min(276, width - space(24), height * 0.36);

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => onClose(popup.level, false)}>
      <View style={s.wrap}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => onClose(popup.level, false)} accessibilityLabel="Close" />
        <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {CONFETTI.map((c, i) => (
            <View
              key={i}
              style={{ position: 'absolute', left: `${c.left}%`, top: `${c.top}%`, width: c.size, height: c.round ? c.size : c.size * 1.5, borderRadius: c.round ? c.size : 2, backgroundColor: c.color, transform: [{ rotate: `${c.turn}deg` }] }}
            />
          ))}
        </View>
        <View style={s.card} accessibilityViewIsModal>
          <ScrollView contentContainerStyle={s.inner} showsVerticalScrollIndicator={false}>
            <Image source={{ uri }} style={{ width: pictureW, aspectRatio: 4 / 5, borderRadius: radius.md }} contentFit="cover" accessibilityLabel={`Your picture: ${card.label}`} />
            <H v="headingLg" style={{ textAlign: 'center', marginTop: space(4) }}>
              {popup.title}
            </H>
            <Txt v="bodyLg" center style={{ marginTop: space(2) }}>
              {popup.body}
            </Txt>
          </ScrollView>
          <View style={{ gap: space(1), paddingHorizontal: space(5), paddingTop: space(4) }}>
            <Button label="Share on LinkedIn" icon={<Icon name="linkedin" size={18} color={colors.primaryForeground} />} onPress={() => onClose(popup.level, true)} />
            <Button kind="ghost" label="Not now" onPress={() => onClose(popup.level, false)} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: 'rgba(4,27,42,0.72)', alignItems: 'center', justifyContent: 'center', padding: space(5) },
  card: { backgroundColor: colors.background, borderRadius: radius.lg + 4, width: '100%', maxWidth: 400, maxHeight: '94%', paddingBottom: space(3) },
  inner: { alignItems: 'center', paddingHorizontal: space(5), paddingTop: space(5) },
});
