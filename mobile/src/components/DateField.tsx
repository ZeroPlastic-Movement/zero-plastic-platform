import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { Txt } from '@/components/ui';
import { colors, radius, space, text } from '@/lib/theme';

/** Day / Month / Year boxes. Calls onChange with "YYYY-MM-DD", or null while incomplete or invalid. */
export function DateField({ label, value, onChange, error }: { label: string; value?: string | null; onChange: (iso: string | null) => void; error?: string | null }) {
  const [y0, m0, d0] = (value ?? '').split('-');
  const [d, setD] = useState(d0 ? String(Number(d0)) : '');
  const [m, setM] = useState(m0 ? String(Number(m0)) : '');
  const [y, setY] = useState(y0 ?? '');

  function emit(nd: string, nm: string, ny: string) {
    const dd = Number(nd);
    const mm = Number(nm);
    const yy = Number(ny);
    if (!dd || !mm || ny.length !== 4) return onChange(null);
    const date = new Date(Date.UTC(yy, mm - 1, dd));
    if (date.getUTCDate() !== dd || date.getUTCMonth() !== mm - 1) return onChange(null);
    onChange(`${ny}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`);
  }
  const box = (v: string, set: (s: string) => void, ph: string, max: number, which: 0 | 1 | 2, flex = 1) => (
    <TextInput
      value={v}
      placeholder={ph}
      placeholderTextColor={colors.placeholder}
      keyboardType="number-pad"
      maxLength={max}
      accessibilityLabel={`${label} ${ph}`}
      onChangeText={(t) => {
        const c = t.replace(/\D/g, '');
        set(c);
        emit(which === 0 ? c : d, which === 1 ? c : m, which === 2 ? c : y);
      }}
      style={{
        width: flex > 1 ? 104 : 72,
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
  );
  return (
    <View style={{ marginBottom: space(4) }}>
      <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginBottom: space(2) }}>
        {label}
      </Txt>
      <View style={{ flexDirection: 'row', gap: space(2) }}>
        {box(d, setD, 'DD', 2, 0)}
        {box(m, setM, 'MM', 2, 1)}
        {box(y, setY, 'YYYY', 4, 2, 1.6)}
      </View>
      {error ? (
        <Txt v="bodySm" color={colors.error} style={{ marginTop: space(1) }}>
          {error}
        </Txt>
      ) : null}
    </View>
  );
}
