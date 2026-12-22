// Design tokens from the handoff theme (zp-theme-v6-final.css), Light theme, Mobile platform values.
// Rule from the handoff: use tokens only, never hard-coded colours in screens.
import { TextStyle } from 'react-native';

export const colors = {
  background: '#FFFFFF', // mobile page
  card: '#F6EDE1', // mobile beige card
  surface: '#FFFFFF', // inputs, tab pill
  page: '#F7F7F7', // grey/100 sections
  foreground: '#5E5A54', // default text
  mutedForeground: '#85807A', // captions, meta
  placeholder: '#85807A',
  contrast: '#082E45', // headings, numbers
  link: '#082E45',
  accent: '#E8F1F6', // selected
  primary: '#8BBA35', // lime fill
  primaryPressed: '#4C762A',
  primaryForeground: '#082E45',
  border: '#DCD9D4',
  input: '#DCD9D4',
  ring: '#064F80',
  disabled: '#DCD9D4',
  disabledForeground: '#85807A',
  brand: '#8BBA35',
  brandAccent: '#FF5845',
  brandDark: '#082E45',
  brandDarkForeground: '#FFFFFF',
  success: '#4E7636',
  successLight: '#E3F5DA',
  warning: '#8A5F01',
  warningLight: '#FEE6AA',
  error: '#CB251C',
  errorLight: '#FFE6E3',
  info: '#31569B',
  infoLight: '#DCEBFD',
  celebrate: '#FFC83D', // gold stars in celebrations
  gradientStart: '#CFF3BE',
  gradientEnd: '#EAECA5',
  progressFill: '#082E45',
  progressTrack: '#FFFFFF',
  white: '#FFFFFF',
} as const;

export const radius = { xs: 4, sm: 8, md: 12, lg: 16, full: 999 } as const;
export const space = (n: number) => n * 4;

const f = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
};

const t = (fontSize: number, lineHeight: number, fontFamily: string, letterSpacingEm = 0): TextStyle => ({
  fontSize,
  lineHeight,
  fontFamily,
  letterSpacing: letterSpacingEm * fontSize,
});

// Text styles (zp-typography-dev-v1).
export const text = {
  displayLg: t(40, 48, f.bold, -0.04),
  displayMd: t(32, 40, f.bold, -0.04),
  headingLg: t(24, 28, f.bold, -0.04),
  headingMd: t(20, 24, f.bold),
  headingSm: t(18, 22, f.bold, -0.02),
  bodyLg: t(16, 20, f.regular),
  bodyLgStrong: t(16, 20, f.semibold),
  bodyMd: t(14, 22, f.regular),
  bodyMdStrong: t(14, 16, f.semibold),
  bodySm: t(12, 16, f.regular),
  bodySmStrong: t(12, 16, f.semibold),
  bodyXs: t(10, 12, f.regular),
  caption: t(12, 15, f.regular),
  labelSection: t(14, 16, f.semibold),
  labelCard: t(12, 12, f.medium),
  labelMeta: t(14, 16, f.regular),
  labelNav: t(12, 12, f.regular),
  labelTag: t(10, 10, f.medium),
} as const;

export const fonts = f;
