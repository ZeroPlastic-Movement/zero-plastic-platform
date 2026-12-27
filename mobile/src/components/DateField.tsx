import { Ref, useImperativeHandle, useRef, useState } from 'react';
import { TextInput, View } from 'react-native';
import { Txt } from '@/components/ui';
import { colors, radius, space, text } from '@/lib/theme';

const BOXES = [
  { hint: 'DD', length: 2, width: 72 },
  { hint: 'MM', length: 2, width: 72 },
  { hint: 'YYYY', length: 4, width: 104 },
];

/** No more digits can follow: 10 is a full day, and so is 4, because no day starts with 4. */
const isFull = (box: number, v: string) => v.length === BOXES[box].length || (box === 0 && v > '3') || (box === 1 && v > '1');

/** "YYYY-MM-DD", or null while incomplete or not a real date. */
function toIso([d, m, y]: string[]) {
  const [dd, mm] = [Number(d), Number(m)];
  if (!dd || !mm || y.length !== 4) return null;
  const date = new Date(Date.UTC(Number(y), mm - 1, dd));
  if (date.getUTCDate() !== dd || date.getUTCMonth() !== mm - 1) return null;
  return `${y}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

/**
 * Day / Month / Year boxes. The cursor moves on by itself when a box is full, and back when an empty
 * box is deleted. Calls onChange with "YYYY-MM-DD", or null while incomplete or invalid.
 */
export function DateField({ label, value, onChange, error, ref }: { label: string; value?: string | null; onChange: (iso: string | null) => void; error?: string | null; ref?: Ref<{ focus: () => void }> }) {
  const [parts, setParts] = useState(() => {
    const [y, m, d] = (value ?? '').split('-');
    return [d ? String(Number(d)) : '', m ? String(Number(m)) : '', y ?? ''];
  });
  const inputs = useRef<(React.ComponentRef<typeof TextInput> | null)[]>([]);

  // Goes to the box that still needs something, or to the day when the date itself is wrong.
  useImperativeHandle(ref, () => ({ focus: () => inputs.current[Math.max(0, parts.findIndex((p, box) => (box === 2 ? p.length !== 4 : !p)))]?.focus() }), [parts]);

  function type(box: number, raw: string) {
    const next = [...parts];
    let at = box;
    let digits = raw.replace(/\D/g, '');
    const grew = digits.length > parts[box].length;
    // Digits typed before the cursor has moved, or a whole pasted date, run on into the next empty boxes.
    for (;;) {
      next[at] = digits.slice(0, BOXES[at].length);
      digits = digits.slice(BOXES[at].length);
      if (!digits || at === 2 || next[at + 1]) break;
      at += 1;
    }
    setParts(next);
    onChange(toIso(next));
    if (grew && at < 2 && isFull(at, next[at])) at += 1;
    if (at !== box) inputs.current[at]?.focus();
  }

  return (
    <View style={{ marginBottom: space(4) }}>
      <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginBottom: space(2) }}>
        {label}
      </Txt>
      <View style={{ flexDirection: 'row', gap: space(2) }}>
        {BOXES.map(({ hint, width }, box) => (
          <TextInput
            key={hint}
            ref={(el) => {
              inputs.current[box] = el;
            }}
            value={parts[box]}
            placeholder={hint}
            placeholderTextColor={colors.placeholder}
            keyboardType="number-pad"
            accessibilityLabel={`${label} ${hint}`}
            accessibilityHint={error ?? undefined}
            onChangeText={(t) => type(box, t)}
            onKeyPress={(e) => {
              if (e.nativeEvent.key === 'Backspace' && box > 0 && !parts[box]) inputs.current[box - 1]?.focus();
            }}
            style={{
              width,
              minHeight: 48,
              borderWidth: 1,
              borderColor: error ? colors.error : colors.input,
              borderRadius: radius.md,
              paddingHorizontal: space(3),
              backgroundColor: colors.surface,
              color: colors.contrast,
              ...text.bodyLg,
            }}
          />
        ))}
      </View>
      {error ? (
        <Txt v="bodySm" color={colors.error} style={{ marginTop: space(1) }}>
          {error}
        </Txt>
      ) : null}
    </View>
  );
}
