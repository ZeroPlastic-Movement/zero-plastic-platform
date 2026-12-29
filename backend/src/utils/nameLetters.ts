import path from 'path';
import fontkit, { Font } from 'fontkit';

// Draws names letter by letter, for the share pictures and the certificate. English, Sinhala and Tamil.

const DIR = path.join(__dirname, '..', '..', 'assets', 'share');
const fontFile = (f: string) => fontkit.openSync(path.join(DIR, f));
let loaded: { medium: Font; bold: Font; sinhala: Font; tamil: Font } | null = null;
const fonts = () =>
  (loaded ??= {
    medium: fontFile('Inter_500Medium.ttf'),
    bold: fontFile('Inter_700Bold.ttf'),
    sinhala: fontFile('NotoSansSinhala_700Bold.ttf'),
    tamil: fontFile('NotoSansTamil_700Bold.ttf'),
  });

export interface TextStyle {
  size: number;
  weight: 500 | 700;
  /** Letter spacing in em. */
  spacing?: number;
}

/** One run per script: a name can be in Sinhala and English. */
function runs(s: string, weight: 500 | 700) {
  return (s.match(/[\u0D80-\u0DFF\u200C\u200D]+|[\u0B80-\u0BFF]+|[^\u0D80-\u0DFF\u0B80-\u0BFF\u200C\u200D]+/g) ?? []).map((text) => {
    const sinhala = /[\u0D80-\u0DFF]/.test(text);
    const tamil = /[\u0B80-\u0BFF]/.test(text);
    const font = sinhala ? fonts().sinhala : tamil ? fonts().tamil : weight === 700 ? fonts().bold : fonts().medium;
    return { text, font, joined: sinhala || tamil };
  });
}

/**
 * Lays text out as outlines, which look the same on every server. `y` grows downwards and the paths
 * grow upwards, so draw each one at (x, y) scaled by (scale, -scale). Characters no font has (emoji) are left out.
 */
export function layoutName(s: string, st: TextStyle): { width: number; letters: { x: number; y: number; scale: number; path: string }[] } {
  let x = 0;
  const letters: { x: number; y: number; scale: number; path: string }[] = [];
  for (const { text, font, joined } of runs(s, st.weight)) {
    // Letter spacing would pull joined Sinhala and Tamil letters apart.
    const spacing = joined ? 0 : (st.spacing ?? 0) * st.size;
    const k = st.size / font.unitsPerEm;
    const { glyphs, positions } = font.layout(text);
    glyphs.forEach((g, i) => {
      if (g.id === 0) return;
      const p = positions[i];
      const d = g.path.toSVG();
      if (d) letters.push({ x: x + p.xOffset * k, y: -p.yOffset * k, scale: k, path: d });
      x += p.xAdvance * k + spacing;
    });
  }
  return { width: x, letters };
}

/** Every letter is in one of the fonts, so nothing would be missing from a printed name. */
export const canDraw = (s: string) =>
  runs(s, 700).every(({ text, font }) => [...text].every((c) => /[\u200C\u200D]/.test(c) || font.hasGlyphForCodePoint(c.codePointAt(0)!)));
