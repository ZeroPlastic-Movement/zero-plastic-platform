// The parts of fontkit 1.x used by utils/nameLetters.ts (the package has no types of its own).
declare module 'fontkit' {
  export interface Font {
    unitsPerEm: number;
    hasGlyphForCodePoint(codePoint: number): boolean;
    layout(text: string): {
      glyphs: { id: number; path: { toSVG(): string } }[];
      positions: { xAdvance: number; xOffset: number; yOffset: number }[];
    };
  }
  const fontkit: { openSync(file: string): Font };
  export default fontkit;
}
