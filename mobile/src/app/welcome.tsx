import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Icon, Row, Txt } from '@/components/ui';
import { colors, space } from '@/lib/theme';

// Onboarding 1: Welcome. Get started and Sign in both open the same Sign in screen.
export default function Welcome() {
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <LinearGradient colors={[colors.card, colors.background]} style={StyleSheet.absoluteFill} />
      <Image source={require('../../assets/images/welcome.jpg')} style={s.photo} contentFit="cover" contentPosition="bottom" />
      <SafeAreaView style={{ flex: 1 }}>
        <View style={{ alignItems: 'center', paddingTop: space(10), paddingHorizontal: space(6) }}>
          <Image source={require('../../assets/images/logo-dark.png')} style={{ width: 168, height: 88 }} contentFit="contain" accessibilityLabel="Zero Plastic Movement" />
          <Txt v="displayMd" color={colors.contrast} center style={{ marginTop: space(10) }}>
            Together for a world without plastic pollution
          </Txt>
          <Txt v="bodyLg" color={colors.contrast} center style={{ marginTop: space(4) }}>
            Join us.
          </Txt>
        </View>
        <View style={{ flex: 1 }} />
        <View style={{ paddingHorizontal: space(4), paddingBottom: space(4) }}>
          <Button label="Get started" onPress={() => router.push('/sign-in')} />
          <Pressable accessibilityRole="link" onPress={() => router.push('/sign-in')} style={{ alignSelf: 'center', marginTop: space(4) }} hitSlop={10}>
            <Row gap={1}>
              <Txt v="bodyMd" color={colors.white}>
                Already a Volunteer?
              </Txt>
              <Txt v="bodyMdStrong" color={colors.white}>
                Sign in
              </Txt>
              <Icon name="chevron-right" size={16} color={colors.white} />
            </Row>
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  photo: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '62%' },
});
