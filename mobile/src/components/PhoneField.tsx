import { ComponentRef, Ref, useMemo, useState } from 'react';
import { Pressable, TextInput } from 'react-native';
import { COUNTRY_NAMES } from '@/lib/countries';
import { callingCode, COUNTRIES, flag, HOME_COUNTRY, PhoneEntry, tidyPhone } from '@/lib/phone';
import { colors, radius, space } from '@/lib/theme';
import { Empty, Field, Icon, ListRow, Sheet, Txt } from './ui';

/** Mobile number with its country. Sri Lanka is chosen at first and stays at the top of the list. */
export function PhoneField({ label, value, onChange, error, ref }: { label: string; value: PhoneEntry; onChange: (v: PhoneEntry) => void; error?: string | null; ref?: Ref<ComponentRef<typeof TextInput>> }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return [...COUNTRIES.filter((c) => c.code === HOME_COUNTRY), ...COUNTRIES.filter((c) => c.code !== HOME_COUNTRY)];
    const dial = term.replace(/^(\+|00)/, '');
    return COUNTRIES.filter((c) => c.name.toLowerCase().includes(term) || c.code.toLowerCase() === term || (/^\d+$/.test(dial) && c.dial.startsWith(`+${dial}`)));
  }, [q]);

  function close() {
    setOpen(false);
    setQ('');
  }

  return (
    <>
      <Field
        ref={ref}
        label={label}
        value={value.text}
        onChangeText={(text) => onChange({ ...value, text })}
        onBlur={() => onChange(tidyPhone(value))}
        keyboardType="phone-pad"
        placeholder={value.country === HOME_COUNTRY ? '071 234 5678' : undefined}
        autoComplete="tel"
        textContentType="telephoneNumber"
        accessibilityLabel={label}
        error={error}
        left={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Country: ${COUNTRY_NAMES[value.country]}, ${callingCode(value.country)}. Change`}
            onPress={() => setOpen(true)}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: space(1),
              minHeight: 48,
              paddingHorizontal: space(3),
              borderWidth: 1,
              borderColor: colors.input,
              borderRadius: radius.md,
              backgroundColor: colors.surface,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Txt v="bodyLg" color={colors.contrast}>
              {flag(value.country)} {callingCode(value.country)}
            </Txt>
            <Icon name="chevron-down" size={18} color={colors.mutedForeground} />
          </Pressable>
        }
      />
      <Sheet visible={open} onClose={close} title="Country">
        <Field label="Search" placeholder="Country name or code" value={q} onChangeText={setQ} autoCorrect={false} />
        {list.length === 0 ? (
          <Empty icon="search" title="No countries found" body="Try another name or code." />
        ) : (
          list.map((c) => (
            <ListRow
              key={c.code}
              title={`${flag(c.code)}  ${c.name}`}
              onPress={() => {
                onChange({ ...value, country: c.code });
                close();
              }}
              right={
                <>
                  <Txt color={colors.mutedForeground}>{c.dial}</Txt>
                  {c.code === value.country ? <Icon name="check" size={20} color={colors.success} /> : null}
                </>
              }
            />
          ))
        )}
      </Sheet>
    </>
  );
}
