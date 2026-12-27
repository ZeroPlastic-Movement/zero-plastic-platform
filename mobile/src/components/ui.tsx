import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useSegments } from 'expo-router';
import { ComponentRef, createContext, ReactNode, Ref, useCallback, useContext, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text as RNText,
  TextInput,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, space, text } from '@/lib/theme';

export type IconName = keyof typeof Feather.glyphMap;

// ---------- Text ----------
type Variant = keyof typeof text;
export function Txt({
  v = 'bodyMd',
  color = colors.foreground,
  style,
  children,
  lines,
  center,
  maxScale,
}: {
  v?: Variant;
  color?: string;
  style?: StyleProp<TextStyle>;
  children: ReactNode;
  lines?: number;
  center?: boolean;
  /** The most this text grows with the phone's text size setting (1.2 = 20% larger). */
  maxScale?: number;
}) {
  return (
    <RNText numberOfLines={lines} maxFontSizeMultiplier={maxScale} style={[text[v], { color }, center && { textAlign: 'center' }, style]}>
      {children}
    </RNText>
  );
}
export const H = ({ children, v = 'headingMd', style, lines }: { children: ReactNode; v?: Variant; style?: StyleProp<TextStyle>; lines?: number }) => (
  <Txt v={v} color={colors.contrast} style={style} lines={lines}>
    {children}
  </Txt>
);

export function Icon({ name, size = 20, color = colors.contrast }: { name: IconName; size?: number; color?: string }) {
  return <Feather name={name} size={size} color={color} />;
}

// ---------- Layout ----------
/**
 * Space to keep free at the bottom of a scrolling screen, so its last item isn't under the phone's
 * own navigation buttons. None on the tab screens, where the tab bar already leaves it.
 */
export function useBottomGap() {
  const insets = useSafeAreaInsets();
  return (useSegments() as string[])[0] === '(tabs)' ? 0 : insets.bottom;
}

export function Screen({
  children,
  scroll = true,
  onRefresh,
  refreshing = false,
  footer,
  padded = true,
  bg = colors.background,
  edges = ['top'],
  scrollRef,
}: {
  children: ReactNode;
  scroll?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  footer?: ReactNode;
  padded?: boolean;
  bg?: string;
  edges?: ('top' | 'bottom')[];
  /** To scroll to a part of the screen, e.g. a field that still has to be filled in. */
  scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
}) {
  const gap = useBottomGap();
  // A bottom bar leaves the space itself.
  const bottom = footer ? 0 : gap;
  const inner = padded ? { paddingHorizontal: space(4), paddingBottom: space(6) + bottom } : { paddingBottom: bottom };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: bg }} edges={edges}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {scroll ? (
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={[{ flexGrow: 1 }, inner]}
            keyboardShouldPersistTaps="handled"
            refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.contrast} /> : undefined}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[{ flex: 1 }, inner]}>{children}</View>
        )}
        {footer}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Top bar with a back arrow and a title. */
export function TopBar({ title, right, onBack }: { title?: string; right?: ReactNode; onBack?: (() => void) | null }) {
  return (
    <View style={s.topBar}>
      {onBack !== null && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={12}
          onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))}
          style={{ marginRight: space(3) }}
        >
          <Icon name="arrow-left" size={24} />
        </Pressable>
      )}
      <H v="headingMd" style={{ flex: 1 }} lines={2}>
        {title ?? ''}
      </H>
      {right}
    </View>
  );
}

/** Fixed bottom bar (project details, forms). */
export function BottomBar({ children, dark }: { children: ReactNode; dark?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        s.bottomBar,
        { paddingBottom: Math.max(insets.bottom + space(2), space(4)) },
        dark ? { backgroundColor: colors.brandDark, borderTopWidth: 0 } : null,
      ]}
    >
      {children}
    </View>
  );
}

export const Row = ({ children, gap = 2, style, center = true }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle>; center?: boolean }) => (
  <View style={[{ flexDirection: 'row', alignItems: center ? 'center' : 'flex-start', gap: space(gap) }, style]}>{children}</View>
);
export const Gap = ({ h = 4 }: { h?: number }) => <View style={{ height: space(h) }} />;

/** `fill`: a tappable card that shares a row equally with the cards next to it. */
export function Card({ children, style, onPress, tone = 'card', fill }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; tone?: 'card' | 'white' | 'page'; fill?: boolean }) {
  const bg = tone === 'card' ? colors.card : tone === 'white' ? colors.surface : colors.page;
  const body = <View style={[s.card, { backgroundColor: bg }, tone === 'white' && s.cardBorder, fill && { flexGrow: 1 }, style]}>{children}</View>;
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1 }, fill && { flex: 1 }]}>
      {body}
    </Pressable>
  ) : (
    body
  );
}

export const SectionLabel = ({ children, right }: { children: ReactNode; right?: ReactNode }) => (
  <Row style={{ justifyContent: 'space-between', marginTop: space(6), marginBottom: space(3) }}>
    <Txt v="labelSection" color={colors.mutedForeground} style={{ textTransform: 'uppercase' }}>
      {children}
    </Txt>
    {right}
  </Row>
);

// ---------- Buttons ----------
type BtnKind = 'primary' | 'outline' | 'navy' | 'ghost' | 'danger';
export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled,
  loading,
  icon,
  style,
  small,
}: {
  label: string;
  onPress?: () => void;
  kind?: BtnKind;
  disabled?: boolean;
  loading?: boolean;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
}) {
  const off = disabled || loading;
  const palette: Record<BtnKind, { bg: string; fg: string; border?: string }> = {
    primary: { bg: colors.primary, fg: colors.primaryForeground },
    navy: { bg: colors.brandDark, fg: colors.white },
    outline: { bg: colors.surface, fg: colors.contrast, border: colors.contrast },
    ghost: { bg: 'transparent', fg: colors.link },
    danger: { bg: colors.error, fg: colors.white },
  };
  const p = palette[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        s.btn,
        small && s.btnSmall,
        { backgroundColor: off && kind !== 'ghost' ? colors.disabled : pressed && kind === 'primary' ? colors.primaryPressed : p.bg },
        p.border && !off ? { borderWidth: 1, borderColor: p.border } : null,
        pressed && kind !== 'primary' ? { opacity: 0.8 } : null,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={colors.contrast} />
      ) : (
        <Row gap={2}>
          {icon}
          <Txt v={small ? 'bodyMdStrong' : 'bodyLgStrong'} color={off ? colors.disabledForeground : p.fg} style={{ flexShrink: 1 }} center>
            {label}
          </Txt>
        </Row>
      )}
    </Pressable>
  );
}

/** `busy`: shows a spinner in place of the icon and ignores taps. */
export function LinkText({
  label,
  onPress,
  icon = 'chevron-right',
  busy,
  style,
}: {
  label: string;
  onPress: () => void;
  icon?: IconName | null;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable accessibilityRole="link" accessibilityState={{ busy: !!busy }} disabled={busy} onPress={onPress} hitSlop={8} style={style}>
      <Row gap={1}>
        <Txt v="bodyMdStrong" color={colors.link} style={{ flexShrink: 1 }}>
          {label}
        </Txt>
        {busy ? <ActivityIndicator size="small" color={colors.link} /> : icon ? <Icon name={icon} size={16} color={colors.link} /> : null}
      </Row>
    </Pressable>
  );
}

export function IconButton({ name, onPress, label }: { name: IconName; onPress: () => void; label: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={10} style={s.iconBtn}>
      <Icon name={name} size={24} />
    </Pressable>
  );
}

/** Notification bell: a plain outline when all is read; a filled red bell with the number when something is unread. */
export function NotificationBell({ unread, onPress }: { unread: number; onPress: () => void }) {
  const on = unread > 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={on ? `Notifications, ${unread} unread` : 'Notifications'}
      onPress={onPress}
      hitSlop={10}
      style={[s.bell, on && { backgroundColor: colors.errorLight }]}
    >
      {on ? <MaterialCommunityIcons name="bell" size={28} color={colors.error} /> : <Icon name="bell" size={24} />}
      {on && (
        <View style={s.bellCount}>
          <RNText allowFontScaling={false} style={[text.bodySmStrong, { color: colors.white }]}>
            {unread > 99 ? '99+' : unread}
          </RNText>
        </View>
      )}
    </Pressable>
  );
}

// ---------- Form ----------
export function Field({
  label,
  error,
  hint,
  optional,
  left,
  ...input
}: TextInputProps & { label: string; error?: string | null; hint?: string; optional?: boolean; /** Sits before the box, on the same row. */ left?: ReactNode; ref?: Ref<ComponentRef<typeof TextInput>> }) {
  const [focus, setFocus] = useState(false);
  const box = (
    <TextInput
      placeholderTextColor={colors.placeholder}
      accessibilityLabel={label}
      accessibilityHint={error || hint}
      {...input}
      onFocus={(e) => {
        setFocus(true);
        input.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocus(false);
        input.onBlur?.(e);
      }}
      style={[
        s.input,
        input.multiline && { height: 110, paddingTop: space(3), textAlignVertical: 'top' },
        focus && { borderColor: colors.ring },
        error ? { borderColor: colors.error } : null,
        input.editable === false && { backgroundColor: colors.page, color: colors.disabledForeground },
        left ? { flex: 1, minWidth: 0 } : null,
        input.style,
      ]}
    />
  );
  return (
    <View style={{ marginBottom: space(4) }}>
      <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginBottom: space(2) }}>
        {label}
        {optional ? <Txt v="bodyMd" color={colors.mutedForeground}> (Optional)</Txt> : null}
      </Txt>
      {left ? (
        <Row gap={2}>
          {left}
          {box}
        </Row>
      ) : (
        box
      )}
      {error ? (
        <Txt v="bodySm" color={colors.error} style={{ marginTop: space(1) }}>
          {error}
        </Txt>
      ) : hint ? (
        <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: space(1) }}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[s.chip, selected && { backgroundColor: colors.brandDark, borderColor: colors.brandDark }]}
    >
      <Txt v="bodySmStrong" color={selected ? colors.white : colors.contrast}>
        {label}
      </Txt>
    </Pressable>
  );
}

/**
 * Tabs in a pill. Two tabs share the width equally; with more, each is as wide as its label needs.
 * Labels grow only a little with the phone's text size, so they stay on one row like the phone's own
 * tabs. If they still don't fit (very small phone), they move to a second row and are never cut off.
 */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View style={s.segment}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="tab"
          accessibilityState={{ selected: value === o.value }}
          onPress={() => onChange(o.value)}
          style={[s.segmentItem, options.length <= 2 && { flexBasis: 0 }, value === o.value && s.segmentOn]}
        >
          <Txt v="bodyMdStrong" color={colors.contrast} center maxScale={1.2}>
            {o.label}
          </Txt>
        </Pressable>
      ))}
    </View>
  );
}

export function SelectCard({
  title,
  subtitle,
  icon,
  selected,
  onPress,
  disabled,
  right,
}: {
  title: string;
  subtitle?: string;
  icon?: IconName;
  selected?: boolean;
  onPress: () => void;
  disabled?: boolean;
  right?: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[s.select, selected && { borderColor: colors.contrast, backgroundColor: colors.accent }, disabled && { opacity: 0.5 }]}
    >
      {icon && (
        <View style={s.selectIcon}>
          <Icon name={icon} size={24} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Txt v="bodyLgStrong" color={colors.contrast}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: 2 }}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {right ?? (selected ? <Icon name="check-circle" size={22} color={colors.success} /> : null)}
    </Pressable>
  );
}

export function Switch({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      onPress={() => onChange(!on)}
      style={[s.switch, { backgroundColor: on ? (disabled ? colors.disabled : colors.primary) : colors.border }]}
    >
      <View style={[s.knob, on ? { alignSelf: 'flex-end' } : null]} />
    </Pressable>
  );
}

// ---------- Status ----------
type TagTone = 'brand' | 'navy' | 'amber' | 'accent' | 'muted' | 'outline' | 'success' | 'info' | 'error' | 'dotted';
export function Tag({ label, tone = 'brand' }: { label: string; tone?: TagTone }) {
  const map: Record<TagTone, { bg: string; fg: string; border?: string; dashed?: boolean }> = {
    brand: { bg: colors.primary, fg: colors.primaryForeground },
    navy: { bg: colors.brandDark, fg: colors.white },
    amber: { bg: colors.warningLight, fg: colors.warning },
    accent: { bg: colors.brandAccent, fg: colors.white },
    muted: { bg: colors.page, fg: colors.mutedForeground },
    outline: { bg: 'transparent', fg: colors.contrast, border: colors.contrast },
    success: { bg: colors.successLight, fg: colors.success },
    info: { bg: colors.infoLight, fg: colors.info },
    error: { bg: colors.errorLight, fg: colors.error },
    dotted: { bg: 'transparent', fg: colors.mutedForeground, border: colors.mutedForeground, dashed: true },
  };
  const t = map[tone];
  return (
    <View
      style={[
        s.tag,
        { backgroundColor: t.bg },
        t.border ? { borderWidth: 1, borderColor: t.border, borderStyle: t.dashed ? 'dashed' : 'solid' } : null,
      ]}
    >
      <Txt v="labelTag" color={t.fg}>
        {label}
      </Txt>
    </View>
  );
}

/** `onPress` opens what the message is about; `onClose` adds a cross that takes the message away. */
export function Banner({
  tone = 'info',
  title,
  body,
  icon,
  onPress,
  onClose,
}: {
  tone?: 'info' | 'success' | 'warning' | 'error';
  title: string;
  body?: string | null;
  icon?: IconName;
  onPress?: () => void;
  onClose?: () => void;
}) {
  const bg = { info: colors.infoLight, success: colors.successLight, warning: colors.warningLight, error: colors.errorLight }[tone];
  const fg = { info: colors.info, success: colors.success, warning: colors.warning, error: colors.error }[tone];
  const ic: IconName = icon ?? ({ info: 'info', success: 'check-circle', warning: 'alert-triangle', error: 'alert-circle' } as const)[tone];
  const content = (
    <>
      <Icon name={ic} size={20} color={fg} />
      <View style={{ flex: 1 }}>
        <Txt v="bodyMdStrong" color={fg}>
          {title}
        </Txt>
        {body ? (
          <Txt v="bodySm" color={fg} style={{ marginTop: 4 }}>
            {body}
          </Txt>
        ) : null}
      </View>
    </>
  );
  // The message and the cross sit side by side, so each gets its own taps.
  return (
    <View style={[s.banner, { backgroundColor: bg }]}>
      {onPress ? (
        <Pressable accessibilityRole="button" onPress={onPress} style={s.bannerContent}>
          {content}
        </Pressable>
      ) : (
        content
      )}
      {onClose && (
        <Pressable accessibilityRole="button" accessibilityLabel="Close message" onPress={onClose} hitSlop={12} style={s.bannerClose}>
          <Icon name="x" size={20} color={fg} />
        </Pressable>
      )}
    </View>
  );
}

export function Empty({ icon = 'inbox', title, body, action }: { icon?: IconName; title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={s.empty}>
      <View style={s.emptyIcon}>
        <Icon name={icon} size={28} />
      </View>
      <H v="headingSm" style={{ textAlign: 'center' }}>
        {title}
      </H>
      {body ? (
        <Txt center color={colors.mutedForeground} style={{ marginTop: space(2) }}>
          {body}
        </Txt>
      ) : null}
      {action ? <View style={{ marginTop: space(5), alignSelf: 'stretch' }}>{action}</View> : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <Empty icon="wifi-off" title="Couldn't load this" body={message} action={<Button kind="outline" label="Try again" onPress={onRetry} />} />;
}

/** Loading placeholder that follows the layout (handoff: skeletons, no spinners). */
export function Skeleton({ h = 16, w = '100%', r = radius.sm, style }: { h?: number; w?: number | `${number}%`; r?: number; style?: StyleProp<ViewStyle> }) {
  const [o] = useState(() => new Animated.Value(0.5));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(o, { toValue: 1, duration: 700, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(o, { toValue: 0.5, duration: 700, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [o]);
  return <Animated.View style={[{ height: h, width: w, borderRadius: r, backgroundColor: colors.border, opacity: o }, style]} />;
}
export const ListSkeleton = ({ rows = 3, h = 96 }: { rows?: number; h?: number }) => (
  <View style={{ gap: space(3), marginTop: space(4) }}>
    {Array.from({ length: rows }).map((_, i) => (
      <Skeleton key={i} h={h} r={radius.lg} />
    ))}
  </View>
);

/** Profile picture (or initials). `verified` adds the blue tick on the corner. */
export function Avatar({ uri, name, size = 48, verified }: { uri?: string | null; name?: string | null; size?: number; verified?: boolean }) {
  const initials = (name || '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
  const picture = uri ? (
    <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.accent }} contentFit="cover" />
  ) : (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
      <Txt v={size > 56 ? 'headingMd' : 'bodyMdStrong'} color={colors.contrast}>
        {initials}
      </Txt>
    </View>
  );
  if (!verified) return picture;
  const tick = Math.max(16, Math.round(size * 0.34));
  return (
    <View style={{ width: size, height: size }}>
      {picture}
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel="Verified Volunteer"
        style={[s.tick, { width: tick + 2, height: tick + 2, borderRadius: tick }]}
      >
        <MaterialCommunityIcons name="check-decagram" size={tick} color={colors.info} allowFontScaling={false} />
      </View>
    </View>
  );
}

export function ProgressBar({ percent, track = colors.progressTrack }: { percent: number; track?: string }) {
  return (
    <View style={{ height: 8, borderRadius: 4, backgroundColor: track, overflow: 'hidden' }}>
      <View style={{ height: 8, width: `${Math.max(0, Math.min(100, percent))}%`, backgroundColor: colors.progressFill, borderRadius: 4 }} />
    </View>
  );
}

export function Meta({ icon, label, color = colors.foreground }: { icon: IconName; label: string; color?: string }) {
  return (
    <Row gap={2}>
      <Icon name={icon} size={16} color={colors.brandAccent} />
      <Txt v="labelMeta" color={color} lines={1} style={{ flexShrink: 1 }}>
        {label}
      </Txt>
    </Row>
  );
}

export function ListRow({ icon, title, subtitle, onPress, right, danger }: { icon?: IconName; title: string; subtitle?: string; onPress?: () => void; right?: ReactNode; danger?: boolean }) {
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress} style={({ pressed }) => [s.listRow, pressed && { opacity: 0.7 }]}>
      {icon && <Icon name={icon} size={20} color={danger ? colors.error : colors.contrast} />}
      <View style={{ flex: 1 }}>
        <Txt v="bodyLg" color={danger ? colors.error : colors.contrast}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: 2 }}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {right ?? (onPress ? <Icon name="chevron-right" size={20} color={colors.mutedForeground} /> : null)}
    </Pressable>
  );
}

// ---------- Sheets and popups ----------
export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.scrim} onPress={onClose} accessibilityLabel="Close" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.sheetWrap} pointerEvents="box-none">
        <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom + space(2), space(5)) }]}>
          <View style={s.grabber} />
          {title ? (
            <Row style={{ justifyContent: 'space-between', marginBottom: space(4) }}>
              <H v="headingMd" style={{ flex: 1 }}>
                {title}
              </H>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={10}>
                <Icon name="x" size={24} />
              </Pressable>
            </Row>
          ) : null}
          <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 560 }}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Popup({
  visible,
  onClose,
  icon,
  iconTone = 'brand',
  title,
  body,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  icon?: IconName;
  iconTone?: 'brand' | 'error' | 'info';
  title: string;
  body?: string | null;
  children?: ReactNode;
}) {
  const bg = { brand: colors.successLight, error: colors.errorLight, info: colors.infoLight }[iconTone];
  const fg = { brand: colors.success, error: colors.error, info: colors.info }[iconTone];
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.popupWrap}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={s.popup}>
          {icon && (
            <View style={[s.popupIcon, { backgroundColor: bg }]}>
              <Icon name={icon} size={28} color={fg} />
            </View>
          )}
          <H v="headingMd" style={{ textAlign: 'center' }}>
            {title}
          </H>
          {body ? (
            <Txt center style={{ marginTop: space(2) }}>
              {body}
            </Txt>
          ) : null}
          <View style={{ marginTop: space(5), gap: space(2), alignSelf: 'stretch' }}>{children}</View>
        </View>
      </View>
    </Modal>
  );
}

// ---------- Toast ----------
type ToastMsg = { id: number; text: string; tone: 'success' | 'error' };
const ToastCtx = createContext<(text: string, tone?: 'success' | 'error') => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const insets = useSafeAreaInsets();
  const show = useCallback((t: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setMsg({ id, text: t, tone });
    setTimeout(() => setMsg((m) => (m?.id === id ? null : m)), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && (
        <View pointerEvents="none" style={[s.toast, { top: insets.top + space(3) }]}>
          <Icon name={msg.tone === 'success' ? 'check-circle' : 'alert-circle'} size={18} color={msg.tone === 'success' ? colors.primary : colors.brandAccent} />
          <Txt v="bodyMdStrong" color={colors.white} style={{ flex: 1 }}>
            {msg.text}
          </Txt>
        </View>
      )}
    </ToastCtx.Provider>
  );
}

// Anything that holds text uses minHeight, not height: phones can be set to a larger text size, and
// text taller than a fixed height is cut off.
const s = StyleSheet.create({
  tick: { position: 'absolute', right: -2, bottom: -2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingVertical: space(4), minHeight: 56 },
  bottomBar: {
    paddingHorizontal: space(4),
    paddingTop: space(4),
    backgroundColor: colors.background,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  card: { borderRadius: radius.lg, padding: space(4) },
  cardBorder: { borderWidth: 1, borderColor: colors.border },
  btn: { minHeight: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(3), paddingVertical: space(2) },
  btnSmall: { minHeight: 40, paddingHorizontal: space(4) },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  bell: { width: 48, height: 48, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  bellCount: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 24,
    height: 24,
    paddingHorizontal: space(1),
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: colors.background,
    backgroundColor: colors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.input,
    borderRadius: radius.md,
    paddingHorizontal: space(4),
    backgroundColor: colors.surface,
    color: colors.contrast,
    ...text.bodyLg,
  },
  chip: { paddingHorizontal: space(3), paddingVertical: space(1), minHeight: 32, maxWidth: '100%', borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, justifyContent: 'center' },
  segment: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: colors.page, borderRadius: radius.md, padding: 4 },
  segmentItem: { flexGrow: 1, minHeight: 36, paddingHorizontal: space(1), paddingVertical: space(1), alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  segmentOn: { backgroundColor: colors.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  select: { flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(4), borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, marginBottom: space(3) },
  selectIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  switch: { width: 48, height: 28, borderRadius: 14, padding: 3, justifyContent: 'center' },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.white },
  tag: { alignSelf: 'flex-start', paddingHorizontal: space(2), paddingVertical: 5, borderRadius: radius.sm },
  banner: { flexDirection: 'row', gap: space(3), padding: space(4), borderRadius: radius.md, alignItems: 'flex-start' },
  bannerContent: { flex: 1, flexDirection: 'row', gap: space(3) },
  bannerClose: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', paddingVertical: space(12), paddingHorizontal: space(6) },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', marginBottom: space(4) },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: space(3), paddingVertical: space(4), borderBottomWidth: 1, borderBottomColor: colors.border },
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(4,27,42,0.5)' },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.background, borderTopLeftRadius: radius.lg + 8, borderTopRightRadius: radius.lg + 8, paddingHorizontal: space(4), paddingTop: space(3) },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: space(4) },
  popupWrap: { flex: 1, backgroundColor: 'rgba(4,27,42,0.5)', alignItems: 'center', justifyContent: 'center', padding: space(6) },
  popup: { backgroundColor: colors.background, borderRadius: radius.lg + 4, padding: space(6), alignItems: 'center', width: '100%', maxWidth: 400 },
  popupIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: space(4) },
  toast: {
    position: 'absolute',
    left: space(4),
    right: space(4),
    flexDirection: 'row',
    gap: space(2),
    alignItems: 'center',
    backgroundColor: colors.brandDark,
    paddingVertical: space(3),
    paddingHorizontal: space(4),
    borderRadius: radius.md,
  },
});

/** Feather has no gem, so gems use the Material Community "diamond" glyph. */
export function GemIcon({ size = 20, color = colors.contrast }: { size?: number; color?: string }) {
  return <MaterialCommunityIcons name="diamond-outline" size={size} color={color} />;
}
