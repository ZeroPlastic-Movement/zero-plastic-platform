import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { Txt } from '@/components/ui';
import { initials } from '@/lib/format';
import { colors, radius, space } from '@/lib/theme';

/** A large photo that fills its box, or the initials. For small round pictures use Avatar. */
export function PersonPhoto({ uri, name, verified, style }: { uri: string | null; name: string; verified?: boolean; style: StyleProp<ViewStyle> }) {
  return (
    <View style={[s.box, style]}>
      {uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" transition={150} accessibilityLabel={name} />
      ) : (
        <Txt v="displayLg" color={colors.contrast} maxScale={1.2}>
          {initials(name)}
        </Txt>
      )}
      {verified ? (
        <View accessible accessibilityRole="image" accessibilityLabel="Verified Volunteer" style={s.tick}>
          <MaterialCommunityIcons name="check-decagram" size={22} color={colors.info} allowFontScaling={false} />
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  box: { backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  tick: { position: 'absolute', right: space(2), bottom: space(2), width: 26, height: 26, borderRadius: radius.full, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
});
