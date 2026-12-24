import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { colors, radius, space } from '@/lib/theme';
import type { ClubListItem, InterestClub } from '@/lib/types';
import { useApi } from '@/lib/useApi';
import { Empty, ErrorState, Field, Icon, ListRow, ListSkeleton, Sheet, Txt } from './ui';

export const universityName = (c: Pick<InterestClub, 'name' | 'university'>) => c.university ?? c.name;

/**
 * Interest university: a Volunteer who isn't a student (e.g. a lecturer) can follow one
 * university club. It is optional and doesn't replace their district club.
 */
export function InterestUniversityField({ value, onChange }: { value: InterestClub | null; onChange: (club: InterestClub | null) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const clubs = useApi<ClubListItem[]>(open ? '/clubs' : null, { type: 'UNIVERSITY' });

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (clubs.data ?? []).filter((c) => !term || `${c.name} ${c.university ?? ''} ${c.district.name}`.toLowerCase().includes(term));
  }, [clubs.data, q]);

  function choose(club: InterestClub | null) {
    onChange(club);
    setOpen(false);
    setQ('');
  }

  return (
    <View style={{ marginBottom: space(4) }}>
      <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginBottom: space(2) }}>
        Interest university
        <Txt v="bodyMd" color={colors.mutedForeground}>
          {' '}
          (Optional)
        </Txt>
      </Txt>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={value ? `Interest university: ${universityName(value)}. Change` : 'Choose an interest university'}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: space(2),
          minHeight: 48,
          paddingHorizontal: space(3),
          paddingVertical: space(2),
          borderWidth: 1,
          borderColor: colors.input,
          borderRadius: radius.md,
          backgroundColor: colors.surface,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <Txt v="bodyLg" color={value ? colors.contrast : colors.placeholder} style={{ flex: 1 }}>
          {value ? universityName(value) : 'Choose a university'}
        </Txt>
        <Icon name="chevron-down" size={20} color={colors.mutedForeground} />
      </Pressable>
      <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: space(1) }}>
        For example, where you teach or studied. You’ll see its projects as well as your district club’s.
      </Txt>

      <Sheet visible={open} onClose={() => setOpen(false)} title="Interest university">
        <Field label="Search" placeholder="Search universities" value={q} onChangeText={setQ} autoCorrect={false} />
        {value ? <ListRow icon="x" title="Remove my interest university" onPress={() => choose(null)} right={null} /> : null}
        {clubs.error ? (
          <ErrorState message={clubs.error.message} onRetry={clubs.reload} />
        ) : !clubs.data ? (
          <ListSkeleton rows={5} h={56} />
        ) : list.length === 0 ? (
          <Empty icon="search" title="No universities found" body="Try another name or district." />
        ) : (
          list.map((c) => (
            <ListRow
              key={c.id}
              icon="book-open"
              title={universityName(c)}
              subtitle={`${c.district.name} District`}
              onPress={() => choose(c)}
              right={c.id === value?.id ? <Icon name="check" size={20} color={colors.success} /> : undefined}
            />
          ))
        )}
      </Sheet>
    </View>
  );
}
