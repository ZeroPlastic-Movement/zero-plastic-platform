import { Image } from 'expo-image';
import { type ReactNode, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { PhotoChoice } from '@/components/PhotoChoice';
import { Button, H, Icon, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { askPhotoCard, useSharePicture } from '@/lib/share';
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

/** `later`: closed without sharing, or without adding a photo. `saved`: the photo is saved and there is nothing to share now. */
export type ShareClose = 'share' | 'later' | 'saved';

// Shown once at first sign-in and at each new level: the Volunteer's picture, ready to share.
// Without a profile photo it asks for one first, showing the picture with their place empty, and then
// turns into the finished picture. One window for both, because phones drop a pop-up opened while another closes.
// It waits for the picture. When that can't be loaded, `fallback` shows and it tries again on the next open.
export function ShareLevelPopup({
  share,
  onShare,
  fallback,
  onClose,
}: {
  share: ShareInfo;
  /** The new answer from the server, after a photo was added. */
  onShare: (share: ShareInfo) => void;
  fallback?: ReactNode;
  onClose: (how: ShareClose) => void;
}) {
  const [asked] = useState(() => (share.addPhoto ? { ...share.addPhoto, card: askPhotoCard(share.cards[0]) } : null));
  const [busy, setBusy] = useState(false);
  const empty = useSharePicture(asked?.card);
  const card = share.cards[0];
  const finished = useSharePicture(share.addPhoto ? undefined : card);
  const { width, height } = useWindowDimensions();
  const popup = share.popup;

  async function photoSaved() {
    const fresh = await api<ShareInfo>('/users/me/share').catch(() => null);
    if (!fresh?.popup || fresh.addPhoto) onClose('saved');
    if (fresh) onShare(fresh);
  }

  const ready = !share.addPhoto && !!popup && !!finished.uri;
  // Until the finished picture is there, the question stays in place with its button busy.
  const asking = !ready && !!asked && (!!share.addPhoto || !finished.failed) && (!!empty.uri || empty.failed);
  if (!ready && !asking) return finished.failed ? <>{fallback}</> : null;
  const saving = asking && (busy || !share.addPhoto);
  const uri = ready ? finished.uri : empty.uri;
  const pictureW = Math.min(276, width - space(24), height * (ready ? 0.36 : asked?.note ? 0.24 : 0.32));
  const later = () => (saving ? undefined : onClose('later'));

  return (
    <Modal visible transparent animationType="fade" onRequestClose={later}>
      <View style={s.wrap}>
        <Pressable style={StyleSheet.absoluteFill} onPress={later} accessibilityLabel="Close" />
        {ready ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {CONFETTI.map((c, i) => (
              <View
                key={i}
                style={{ position: 'absolute', left: `${c.left}%`, top: `${c.top}%`, width: c.size, height: c.round ? c.size : c.size * 1.5, borderRadius: c.round ? c.size : 2, backgroundColor: c.color, transform: [{ rotate: `${c.turn}deg` }] }}
              />
            ))}
          </View>
        ) : null}
        <View style={s.card} accessibilityViewIsModal>
          <ScrollView contentContainerStyle={s.inner} showsVerticalScrollIndicator={false}>
            {uri ? (
              <Image
                source={{ uri }}
                style={{ width: pictureW, aspectRatio: 4 / 5, borderRadius: radius.md }}
                contentFit="cover"
                accessibilityLabel={ready ? `Your picture: ${card.label}` : 'Your picture, with an empty place for your photo'}
              />
            ) : null}
            <H v="headingLg" style={{ textAlign: 'center', marginTop: space(4) }}>
              {ready ? popup.title : asked?.title}
            </H>
            <Txt v="bodyLg" center style={{ marginTop: space(2) }}>
              {ready ? popup.body : asked?.body}
            </Txt>
          </ScrollView>
          <View style={{ gap: space(1), paddingHorizontal: space(5), paddingTop: space(4) }}>
            {/* With the buttons, so it is in view on small phones and with large text. */}
            {asking && asked.note ? (
              <View style={s.note}>
                <Icon name="info" size={18} />
                <Txt v="bodySm" color={colors.contrast} style={{ flex: 1 }}>
                  {asked.note}
                </Txt>
              </View>
            ) : null}
            {ready ? (
              <Button label="Share my picture" icon={<Icon name="share-2" size={18} color={colors.primaryForeground} />} onPress={() => onClose('share')} />
            ) : (
              <PhotoChoice busy={saving} onBusy={setBusy} onSaved={photoSaved} />
            )}
            <Button kind="ghost" label="Not now" disabled={saving} onPress={later} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: 'rgba(4,27,42,0.72)', alignItems: 'center', justifyContent: 'center', padding: space(5) },
  card: { backgroundColor: colors.background, borderRadius: radius.lg + 4, width: '100%', maxWidth: 400, maxHeight: '94%', paddingBottom: space(3) },
  note: { flexDirection: 'row', alignItems: 'center', gap: space(3), backgroundColor: colors.accent, borderRadius: radius.md, padding: space(3), marginBottom: space(2) },
  inner: { alignItems: 'center', paddingHorizontal: space(5), paddingTop: space(5) },
});
