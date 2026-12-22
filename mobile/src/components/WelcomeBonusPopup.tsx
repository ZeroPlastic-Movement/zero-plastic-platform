import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { Button, GemIcon, H, Txt } from '@/components/ui';
import { colors, radius, space } from '@/lib/theme';

const native = Platform.OS !== 'web';
const STAGE = 220;
const COLORS = [colors.primary, colors.celebrate, colors.brandAccent, colors.white, colors.gradientStart];

type Shape = 'star' | 'plus' | 'dot' | 'strip';
const SHAPES: Shape[] = ['star', 'strip', 'dot', 'star', 'plus', 'strip'];

/** Two bursts of confetti, spread evenly round the gem. Fixed, so every phone shows the same show. */
const PIECES = Array.from({ length: 44 }, (_, i) => {
  const second = i >= 26;
  const angle = i * 2.39996; // golden angle: no gaps and no visible pattern
  const reach = 110 + ((i * 47) % 100);
  return {
    dx: Math.cos(angle) * reach,
    dy: Math.sin(angle) * reach - 40,
    fall: 70 + ((i * 31) % 90),
    size: 10 + ((i * 13) % 12),
    spin: (i % 2 ? 1 : -1) * (180 + ((i * 53) % 360)),
    color: COLORS[i % COLORS.length],
    shape: SHAPES[i % SHAPES.length],
    second,
  };
});

function ShapeIcon({ shape, size, color }: { shape: Shape; size: number; color: string }) {
  if (shape === 'dot') return <View style={{ width: size * 0.6, height: size * 0.6, borderRadius: size, backgroundColor: color }} />;
  if (shape === 'strip') return <View style={{ width: size * 0.4, height: size, borderRadius: 2, backgroundColor: color }} />;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {shape === 'star' ? (
        <Path
          d="M12 2.2l2.9 6.2 6.8.8-5 4.6 1.3 6.7L12 17.2l-6 3.3 1.3-6.7-5-4.6 6.8-.8z"
          fill={color}
          stroke={color}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
      ) : (
        <>
          <Rect x={10} y={1} width={4} height={7.5} rx={2} fill={color} />
          <Rect x={10} y={15.5} width={4} height={7.5} rx={2} fill={color} />
          <Rect x={1} y={10} width={7.5} height={4} rx={2} fill={color} />
          <Rect x={15.5} y={10} width={7.5} height={4} rx={2} fill={color} />
        </>
      )}
    </Svg>
  );
}

/** The five shapes round the gem: three big stars in an arc and two sparkles. */
const STARS: { x: number; y: number; size: number; tilt: number; color: string; shape: Shape }[] = [
  { x: -88, y: -16, size: 56, tilt: -14, color: colors.brandAccent, shape: 'star' },
  { x: 0, y: -60, size: 70, tilt: 8, color: colors.celebrate, shape: 'star' },
  { x: 88, y: -16, size: 56, tilt: 16, color: colors.primary, shape: 'star' },
  { x: -100, y: 50, size: 36, tilt: 0, color: colors.primary, shape: 'plus' },
  { x: 100, y: 50, size: 36, tilt: 0, color: colors.celebrate, shape: 'plus' },
];

// Welcome bonus: shown once per Volunteer on Home (the API remembers it). The gem pops in, stars fly
// out, confetti bursts past the card twice and the gems count up. With "Reduce motion" on, it is still.
export function WelcomeBonusPopup({ gems, onClose }: { gems: number; onClose: (seeWays: boolean) => void }) {
  const [a] = useState(() => ({
    card: new Animated.Value(0),
    gem: new Animated.Value(0),
    stars: STARS.map(() => new Animated.Value(0)),
    burst1: new Animated.Value(0),
    burst2: new Animated.Value(0),
    idle: new Animated.Value(0),
  }));
  const [count, setCount] = useState(0);
  const [still, setStill] = useState(false);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const spring = (v: Animated.Value, delay = 0) => Animated.spring(v, { toValue: 1, friction: 5, tension: 70, delay, useNativeDriver: native });
    const burst = (v: Animated.Value, delay: number) =>
      Animated.timing(v, { toValue: 1, duration: 1900, delay, easing: Easing.out(Easing.quad), useNativeDriver: native });
    const show = Animated.parallel([
      Animated.spring(a.card, { toValue: 1, friction: 8, tension: 80, useNativeDriver: native }),
      spring(a.gem, 180),
      ...a.stars.map((v, i) => spring(v, 380 + i * 110)),
      burst(a.burst1, 380),
      burst(a.burst2, 1150),
    ]);
    const idle = Animated.loop(
      Animated.sequence([
        Animated.timing(a.idle, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
        Animated.timing(a.idle, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
      ]),
    );

    void AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (stopped) return;
        if (reduce) {
          [a.card, a.gem, ...a.stars].forEach((v) => v.setValue(1));
          setStill(true);
          setCount(gems);
          return;
        }
        show.start();
        idle.start();
        const start = Date.now() + 450;
        timer = setInterval(() => {
          const t = Math.max(0, Math.min(1, (Date.now() - start) / 900));
          setCount(Math.round(gems * t));
          if (t === 1) clearInterval(timer);
        }, 40);
      });
    return () => {
      stopped = true;
      clearInterval(timer);
      show.stop();
      idle.stop();
    };
  }, [a, gems]);

  const pulse = a.idle.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] });

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => onClose(false)}>
      <View style={s.wrap}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => onClose(false)} accessibilityLabel="Close" />
        <Animated.View
          accessibilityViewIsModal
          style={[s.card, { opacity: a.card, transform: [{ scale: a.card.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }] }]}
        >
          <View style={s.stage} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {STARS.map((x, i) => {
              const wobble = a.idle.interpolate({ inputRange: [0, 1], outputRange: [`${x.tilt - 5}deg`, `${x.tilt + 5}deg`] });
              return (
                <Animated.View
                  key={i}
                  style={[
                    s.center,
                    {
                      transform: [
                        { translateX: a.stars[i].interpolate({ inputRange: [0, 1], outputRange: [0, x.x] }) },
                        { translateY: a.stars[i].interpolate({ inputRange: [0, 1], outputRange: [0, x.y] }) },
                        { scale: a.stars[i] },
                        { rotate: wobble },
                      ],
                    },
                  ]}
                >
                  <ShapeIcon shape={x.shape} size={x.size} color={x.color} />
                </Animated.View>
              );
            })}
            <Animated.View style={[s.center, { top: space(12), transform: [{ scale: Animated.multiply(a.gem, pulse) }] }]}>
              <View style={s.gem}>
                <GemIcon size={56} color={colors.primary} />
              </View>
            </Animated.View>
          </View>

          <Txt v="displayLg" color={colors.contrast} center>
            +{count} gems
          </Txt>
          <H v="headingMd" style={{ textAlign: 'center', marginTop: space(2) }}>
            Welcome bonus
          </H>
          <Txt v="bodyLg" center style={{ marginTop: space(2) }}>
            Congratulations! These {gems} gems are our gift for joining. Do good deeds to collect more, and spend your gems on rewards.
          </Txt>
          <View style={{ marginTop: space(5), gap: space(2), alignSelf: 'stretch' }}>
            <Button label="Continue" onPress={() => onClose(false)} />
            <Button kind="ghost" label="See ways to earn more" onPress={() => onClose(true)} />
          </View>

          {/* Above the card and past its edges; never blocks a tap. */}
          {!still && (
            <View pointerEvents="none" style={s.confetti}>
              {PIECES.map((p, i) => {
                const t = p.second ? a.burst2 : a.burst1;
                return (
                  <Animated.View
                    key={i}
                    style={[
                      s.center,
                      {
                        opacity: t.interpolate({ inputRange: [0, 0.02, 0.65, 1], outputRange: [0, 1, 1, 0] }),
                        transform: [
                          { translateX: t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, p.dx, p.dx * 1.15] }) },
                          { translateY: t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, p.dy, p.dy + p.fall] }) },
                          { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${p.spin}deg`] }) },
                        ],
                      },
                    ]}
                  >
                    <ShapeIcon shape={p.shape} size={p.size} color={p.color} />
                  </Animated.View>
                );
              })}
            </View>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: 'rgba(4,27,42,0.6)', alignItems: 'center', justifyContent: 'center', padding: space(6) },
  card: { backgroundColor: colors.background, borderRadius: radius.lg + 4, paddingHorizontal: space(6), paddingBottom: space(5), alignItems: 'center', width: '100%', maxWidth: 400 },
  stage: { height: STAGE, alignSelf: 'stretch' },
  confetti: { position: 'absolute', top: 0, left: 0, right: 0, height: STAGE },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  gem: { width: 100, height: 100, borderRadius: 50, backgroundColor: colors.brandDark, alignItems: 'center', justifyContent: 'center' },
});
