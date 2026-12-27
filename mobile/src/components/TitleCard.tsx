import { StyleSheet, View } from 'react-native';
import { Icon, Row, Txt } from '@/components/ui';
import { colors, radius, space } from '@/lib/theme';
import type { ClubTitle } from '@/lib/types';

/** Exco and board titles a Volunteer holds now, on one dark card. */
export function TitleCard({ titles }: { titles?: ClubTitle[] }) {
  if (!titles?.length) return null;
  return (
    <View style={s.card}>
      {titles.map((t, i) => (
        <Row key={`${t.clubName}-${t.title}-${i}`} gap={3} style={[s.row, i > 0 && s.line]}>
          <View style={s.icon}>
            <Icon name="award" size={26} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt v="headingMd" color={colors.white}>
              {t.title}
            </Txt>
            <Txt color={colors.white} style={{ marginTop: 2 }}>
              {t.clubName}
            </Txt>
            <Txt v="bodySmStrong" color={colors.gradientStart} style={{ marginTop: 2 }}>
              {t.kind === 'BOARD' ? 'Board' : 'Exco'} {t.term}
            </Txt>
          </View>
        </Row>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  card: { width: '100%', marginTop: space(4), borderRadius: radius.lg, paddingHorizontal: space(4), backgroundColor: colors.brandDark },
  row: { paddingVertical: space(4) },
  line: { borderTopWidth: 1, borderTopColor: colors.ring },
  icon: { width: 48, height: 48, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
});
