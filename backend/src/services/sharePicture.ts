import fs from 'fs';
import path from 'path';
import { Resvg } from '@resvg/resvg-js';
import fontkit, { Font } from 'fontkit';
import sharp from 'sharp';

// Draws the picture a Volunteer shares on social media: their photo inside the "0" of the ZeroPlastic
// logo, with their level in large type and one colour per level ("Zero frame", chosen 25 Dec 2026).
// Made here and not in the app, so a change to the design needs no app release.

export const PICTURE_W = 1080;
export const PICTURE_H = 1350; // 4:5, the tallest shape most social media apps show in full on a phone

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

const NAVY = '#082E45';
const LIME = '#8BBA35';
const CORAL = '#FF5845';

interface Look {
  bg: string;
  text: string;
  soft: string;
  logo: 'logo-dark' | 'logo-light' | 'logo-navy';
  /** The frame, and its short middle piece. */
  frame: string;
  accent: string;
}

const PLAIN: Look = { bg: '#F6EDE1', text: NAVY, soft: '#5E5A54', logo: 'logo-dark', frame: LIME, accent: CORAL };
const MINT: Look = { bg: '#CFF3BE', text: NAVY, soft: '#2F5147', logo: 'logo-dark', frame: '#5E8F1E', accent: CORAL };

/** One look per level key. A level without its own look gets the plain one. */
const LOOKS: Record<string, Look> = {
  CERTIFIED: MINT,
  HERO: { bg: LIME, text: NAVY, soft: '#143C4B', logo: 'logo-navy', frame: NAVY, accent: '#FFFFFF' },
  SUPER_HERO: { bg: CORAL, text: NAVY, soft: '#10273A', logo: 'logo-navy', frame: NAVY, accent: '#FFFFFF' },
  LEGENDARY: { bg: '#FFC83D', text: NAVY, soft: '#4A4320', logo: 'logo-navy', frame: NAVY, accent: CORAL },
  TITAN: { bg: NAVY, text: '#FFFFFF', soft: '#B9CBD6', logo: 'logo-light', frame: LIME, accent: CORAL },
  PLATINUM: { bg: 'url(#platinum)', text: NAVY, soft: '#45606F', logo: 'logo-dark', frame: LIME, accent: CORAL },
  START: MINT,
};

export interface PictureInput {
  look: string;
  /** A smaller line above the large words. */
  lead?: string;
  /** The large words at the bottom, on two lines. */
  headline: [string, string];
  /** A large number with small lines under it, or only the small lines. */
  stat?: { value?: string; lines: string[] } | null;
  name: string;
  club: string | null;
  photo: Buffer | null;
  /** Shows a camera and "Your photo" in the frame: only to ask for a photo, never to share. */
  askPhoto?: boolean;
}

interface Style {
  size: number;
  weight: 500 | 700;
  /** Letter spacing in em. */
  spacing?: number;
}

/**
 * Lays text out as outlines. The SVG renderer's own text support breaks Sinhala and Tamil letters,
 * and outlines look the same on every server. Characters no font has (emoji) are left out.
 */
function outline(s: string, st: Style): { width: number; paths: string } {
  let x = 0;
  let paths = '';
  // One run per script: a name can be in Sinhala and English.
  for (const run of s.match(/[\u0D80-\u0DFF\u200C\u200D]+|[\u0B80-\u0BFF]+|[^\u0D80-\u0DFF\u0B80-\u0BFF\u200C\u200D]+/g) ?? []) {
    const sinhala = /[\u0D80-\u0DFF]/.test(run);
    const tamil = /[\u0B80-\u0BFF]/.test(run);
    const font = sinhala ? fonts().sinhala : tamil ? fonts().tamil : st.weight === 700 ? fonts().bold : fonts().medium;
    // Letter spacing would pull joined Sinhala and Tamil letters apart.
    const spacing = sinhala || tamil ? 0 : (st.spacing ?? 0) * st.size;
    const k = st.size / font.unitsPerEm;
    const { glyphs, positions } = font.layout(run);
    glyphs.forEach((g, i) => {
      if (g.id === 0) return;
      const p = positions[i];
      const d = g.path.toSVG();
      if (d) paths += `<path transform="translate(${(x + p.xOffset * k).toFixed(2)} ${(-p.yOffset * k).toFixed(2)}) scale(${k} ${-k})" d="${d}"/>`;
      x += p.xAdvance * k + spacing;
    });
  }
  return { width: x, paths };
}

function textTag(s: string, x: number, y: number, st: Style, fill: string) {
  return `<g transform="translate(${x} ${y})" fill="${fill}">${outline(s, st).paths}</g>`;
}

const widthOf = (s: string, st: Style) => outline(s, st).width;

/** Breaks text into lines that fit. The last allowed line is cut with "…" when there is more. */
function wrap(s: string, st: Style, max: number, maxLines: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of s.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (!line || widthOf(next, st) <= max) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  const kept = lines.slice(0, maxLines);
  if (lines.length > maxLines) kept[maxLines - 1] += '…';
  return kept.map((l) => {
    if (widthOf(l, st) <= max) return l;
    let cut = [...l.replace(/…$/, '')];
    while (cut.length > 1 && widthOf(`${cut.join('')}…`, st) > max) cut = cut.slice(0, -1);
    return `${cut.join('')}…`;
  });
}

/** Makes one line as large as fits. */
function fit(lines: string[], st: Style, max: number): Style {
  const widest = Math.max(...lines.map((l) => widthOf(l, st)));
  return widest <= max ? st : { ...st, size: Math.floor((st.size * max) / widest) };
}

export function initials(name: string) {
  const words = name.split(/\s+/).filter(Boolean);
  const first = (w?: string) => (w ? [...w][0].toUpperCase() : '');
  return first(words[0]) + (words.length > 1 ? first(words[words.length - 1]) : '');
}

const dataUri = (mime: string, b: Buffer) => `data:${mime};base64,${b.toString('base64')}`;

// The app's camera icon (Feather, 24 x 24).
const CAMERA = '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>';
const ASK_STYLE: Style = { size: 42, weight: 700, spacing: -0.02 };

const FRAME = { x: 548, y: 72, w: 460, h: 790, stroke: 26 };

function frameSvg(look: Look) {
  const { x, y, w, h, stroke } = FRAME;
  const r = (w - stroke) / 2;
  const left = x + stroke / 2;
  const right = x + w - stroke / 2;
  const top = y + stroke / 2 + r;
  const bottom = y + h - stroke / 2 - r;
  const gap = stroke + 30; // space between the round ends of two pieces
  const a = y + h * 0.36;
  const b = y + h * 0.6;
  return `<g fill="none" stroke-width="${stroke}" stroke-linecap="round">
<path stroke="${look.frame}" d="M${left} ${b}V${top}A${r} ${r} 0 0 1 ${right} ${top}V${a}"/>
<path stroke="${look.accent}" d="M${right} ${a + gap}V${b + stroke}"/>
<path stroke="${look.frame}" d="M${right} ${b + stroke + gap}V${bottom}A${r} ${r} 0 0 1 ${left} ${bottom}V${b + gap}"/></g>`;
}

export async function drawSharePicture(input: PictureInput): Promise<Buffer> {
  const look = LOOKS[input.look] ?? PLAIN;
  const pad = FRAME.stroke + 16;
  const inner = { x: FRAME.x + pad, y: FRAME.y + pad, w: FRAME.w - pad * 2, h: FRAME.h - pad * 2 };

  let photo: Buffer | null = null;
  if (input.photo) {
    try {
      // rotate() turns phone photos the right way up.
      photo = await sharp(input.photo, { limitInputPixels: 60_000_000 }).rotate().resize(inner.w, inner.h, { fit: 'cover' }).flatten({ background: '#E8F1F6' }).jpeg({ quality: 92 }).toBuffer();
    } catch {
      photo = null; // not a picture we can read: use the initials
    }
  }

  const colX = 72;
  const colW = 440;
  // Left column, built upwards from the bottom of the frame.
  const club = input.club ? wrap(input.club, { size: 30, weight: 500 }, colW, 3) : [];
  // A long name gets smaller letters before any of it is cut.
  let nameStyle: Style = { size: 46, weight: 700, spacing: -0.03 };
  let name = wrap(input.name, nameStyle, colW, 2);
  for (const [size, lines] of [[38, 3], [34, 4]] as const) {
    if (!name.some((l) => l.endsWith('…'))) break;
    nameStyle = { ...nameStyle, size };
    name = wrap(input.name, nameStyle, colW, lines);
  }
  const parts: string[] = [];
  let y = FRAME.y + FRAME.h - 8 - (input.lead ? 90 : 0); // the lead needs the space under the frame
  for (const l of [...club].reverse()) {
    parts.push(textTag(l, colX, y, { size: 30, weight: 500 }, look.soft));
    y -= 38;
  }
  if (club.length) y -= 8;
  for (const l of [...name].reverse()) {
    parts.push(textTag(l, colX, y, nameStyle, look.text));
    y -= Math.round(nameStyle.size * 1.13);
  }
  if (input.stat) {
    y -= 40;
    for (const l of [...input.stat.lines].reverse()) {
      parts.push(textTag(l, colX, y, { size: 34, weight: 500 }, look.soft));
      y -= 43;
    }
    if (input.stat.value) parts.push(textTag(input.stat.value, colX - 4, y - 8, fit([input.stat.value], { size: 124, weight: 700, spacing: -0.05 }, colW), look.text));
  }

  const head = fit(input.headline, { size: input.lead ? 160 : 184, weight: 700, spacing: -0.055 }, PICTURE_W - 62 - 60);
  const base2 = PICTURE_H - 108;
  const mark = initials(input.name) || 'ZP';
  const markStyle: Style = { size: 150, weight: 700, spacing: -0.04 };
  const centre = (s: string, dy: number, st: Style) => textTag(s, inner.x + (inner.w - widthOf(s, st)) / 2, inner.y + inner.h / 2 + dy, st, NAVY);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${PICTURE_W}" height="${PICTURE_H}" viewBox="0 0 ${PICTURE_W} ${PICTURE_H}">
<defs><linearGradient id="platinum" x1="0.25" y1="0" x2="0.75" y2="1"><stop offset="0" stop-color="#F4F8FA"/><stop offset="0.55" stop-color="#C9D6DE"/><stop offset="1" stop-color="#E9F0F3"/></linearGradient>
<clipPath id="zero"><rect x="${inner.x}" y="${inner.y}" width="${inner.w}" height="${inner.h}" rx="${inner.w / 2}"/></clipPath></defs>
<rect width="100%" height="100%" fill="${look.bg}"/>
<image x="72" y="72" width="300" height="${(300 * 330) / 632}" xlink:href="${dataUri('image/png', fs.readFileSync(path.join(DIR, `${look.logo}.png`)))}"/>
<g clip-path="url(#zero)"><rect x="${inner.x}" y="${inner.y}" width="${inner.w}" height="${inner.h}" fill="#E8F1F6"/>${
    photo
      ? `<image x="${inner.x}" y="${inner.y}" width="${inner.w}" height="${inner.h}" xlink:href="${dataUri('image/jpeg', photo)}"/>`
      : input.askPhoto
        ? `<g transform="translate(${inner.x + inner.w / 2 - 60} ${inner.y + inner.h / 2 - 122}) scale(5)" fill="none" stroke="${NAVY}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${CAMERA}</g>${centre('Your', 66, ASK_STYLE)}${centre('photo', 114, ASK_STYLE)}`
        : centre(mark, 54, markStyle)
  }</g>
${frameSvg(look)}
${parts.join('\n')}
${input.lead ? textTag(input.lead, 70, base2 - head.size * 0.98 - head.size * 0.73 - 48, { size: 58, weight: 700, spacing: -0.03 }, look.text) : ''}
${textTag(input.headline[0], 62, base2 - head.size * 0.98, head, look.text)}
${textTag(input.headline[1], 62, base2, head, look.text)}
</svg>`;
  const png = new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng();
  return sharp(png).jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer();
}
