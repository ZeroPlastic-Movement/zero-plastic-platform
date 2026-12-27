import { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DateField } from '@/components/DateField';
import { PastLabel, ProjectCard, rsvpOf } from '@/components/ProjectCard';
import { Button, Chip, Empty, ErrorState, H, Icon, ListSkeleton, Row, Segmented, Sheet, Txt } from '@/components/ui';
import { isoDay } from '@/lib/format';
import { withoutClub } from '@/lib/club';
import { useSession } from '@/lib/session';
import { colors, radius, space, text } from '@/lib/theme';
import type { District, MyProjectItem, Project } from '@/lib/types';
import { useApi } from '@/lib/useApi';

type Where = 'MY_CLUB' | 'INTEREST' | 'DISTRICT' | 'ALL';
type When = 'ANY' | 'TODAY' | 'WEEK' | 'WEEKEND' | 'DATE';
type Format = 'ALL' | 'IN_PERSON' | 'ONLINE';
type Filters = { where: Where; districtId: string | null; when: When; date: string | null; format: Format };
const DEFAULT: Filters = { where: 'MY_CLUB', districtId: null, when: 'ANY', date: null, format: 'ALL' };

function range(f: Filters): { from?: string; to?: string } {
  const d0 = new Date();
  d0.setHours(0, 0, 0, 0);
  const add = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000);
  switch (f.when) {
    case 'TODAY':
      return { from: d0.toISOString(), to: add(d0, 1).toISOString() };
    case 'WEEK':
      return { from: d0.toISOString(), to: add(d0, 7).toISOString() };
    case 'WEEKEND': {
      const sat = add(d0, (6 - d0.getDay() + 7) % 7);
      return { from: (d0.getDay() === 0 ? d0 : sat).toISOString(), to: add(sat, 2).toISOString() };
    }
    case 'DATE': {
      if (!f.date) return {};
      const d = new Date(`${f.date}T00:00:00`);
      return { from: d.toISOString(), to: add(d, 1).toISOString() };
    }
    default:
      return {};
  }
}

// Projects tab: Upcoming / Past, search and the filter sheet (Journey 2).
export default function Projects() {
  const { me, club } = useSession();
  // Without a club, every project is theirs to join.
  const noClub = withoutClub(club);
  const interest = me?.profile?.interestClub ?? null;
  const [tab, setTab] = useState<'UPCOMING' | 'PAST'>('UPCOMING');
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState<Filters>(DEFAULT);
  const [draft, setDraft] = useState<Filters>(DEFAULT);
  const [sheet, setSheet] = useState(false);

  const query = {
    when: tab,
    where: filters.where,
    districtId: filters.where === 'DISTRICT' ? filters.districtId ?? undefined : undefined,
    format: filters.format === 'ALL' ? undefined : filters.format,
    q: q.trim() || undefined,
    ...(tab === 'UPCOMING' ? range(filters) : {}),
  };
  const list = useApi<Project[]>('/projects', query);
  const mine = useApi<{ items: MyProjectItem[] }>(tab === 'PAST' ? '/users/me/projects' : null, { when: 'PAST' });
  const districts = useApi<District[]>('/districts');

  const active = filters.where !== 'MY_CLUB' || filters.when !== 'ANY' || filters.format !== 'ALL';
  const attended = useMemo(() => new Map((mine.data?.items ?? []).map((m) => [m.id, m])), [mine.data]);

  function pastLabel(p: Project): PastLabel {
    if (p.status === 'CANCELLED') return 'Cancelled';
    const m = attended.get(p.id);
    if (m?.attendance?.checkedInAt) return 'Attended';
    if (rsvpOf(p) === 'GOING' || m?.rsvp === 'GOING') return 'Missed';
    return 'Ended';
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top']}>
      <View style={{ paddingHorizontal: space(4), paddingTop: space(4), gap: space(3) }}>
        <H v="headingLg">Projects</H>
        <Row gap={2}>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space(2), borderWidth: 1, borderColor: colors.input, borderRadius: radius.md, paddingHorizontal: space(3), minHeight: 44 }}>
            <Icon name="search" size={18} color={colors.mutedForeground} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder="Search projects"
              placeholderTextColor={colors.placeholder}
              style={{ flex: 1, color: colors.contrast, ...text.bodyLg }}
              returnKeyType="search"
              autoCorrect={false}
            />
            {q ? (
              <Pressable onPress={() => setQ('')} accessibilityLabel="Clear search" hitSlop={8}>
                <Icon name="x" size={18} color={colors.mutedForeground} />
              </Pressable>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Filters"
            onPress={() => {
              setDraft(filters);
              setSheet(true);
            }}
            style={{ width: 44, height: 44, borderRadius: radius.md, borderWidth: 1, borderColor: active ? colors.contrast : colors.input, backgroundColor: active ? colors.accent : colors.surface, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name="sliders" size={20} />
          </Pressable>
        </Row>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'UPCOMING', label: 'Upcoming' },
            { value: 'PAST', label: 'Past' },
          ]}
        />
      </View>

      {list.loading ? (
        <View style={{ paddingHorizontal: space(4) }}>
          <ListSkeleton rows={3} h={260} />
        </View>
      ) : list.error ? (
        <ErrorState message={list.error.message} onRetry={list.reload} />
      ) : (
        <FlatList
          data={list.data ?? []}
          keyExtractor={(p) => p.id}
          contentContainerStyle={{ padding: space(4), gap: space(4), flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={list.refreshing} onRefresh={list.refresh} />}
          renderItem={({ item }) => <ProjectCard project={item} past={tab === 'PAST' ? pastLabel(item) : null} />}
          ListEmptyComponent={
            q.trim() ? (
              <Empty
                icon="search"
                title="No projects found"
                body={`Nothing matches "${q.trim()}". Try a place, a club or change filters.`}
                action={<Button kind="outline" label="Clear search" onPress={() => setQ('')} />}
              />
            ) : tab === 'PAST' ? (
              <Empty icon="archive" title="No past projects yet" body={noClub ? 'Projects that have ended show here.' : 'Projects your club has run will show here.'} />
            ) : active ? (
              <Empty icon="filter" title="No projects match these filters" action={<Button kind="outline" label="Reset filters" onPress={() => setFilters(DEFAULT)} />} />
            ) : noClub ? (
              <Empty icon="calendar" title="No upcoming projects" body="New projects show here as soon as a club posts them." />
            ) : (
              <Empty
                icon="calendar"
                title="No upcoming projects"
                body="Your club has no projects planned yet. Look at projects by other clubs."
                action={<Button kind="outline" label="Show all Sri Lanka" onPress={() => setFilters({ ...DEFAULT, where: 'ALL' })} />}
              />
            )
          }
        />
      )}

      <Sheet visible={sheet} onClose={() => setSheet(false)} title="Filters">
        <Txt v="labelSection" color={colors.contrast} style={{ marginBottom: space(2) }}>
          Where
        </Txt>
        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          <Chip label={noClub ? 'All projects' : interest ? 'My club and university' : 'My club'} selected={draft.where === 'MY_CLUB'} onPress={() => setDraft({ ...draft, where: 'MY_CLUB' })} />
          {interest ? <Chip label="Interest university" selected={draft.where === 'INTEREST'} onPress={() => setDraft({ ...draft, where: 'INTEREST' })} /> : null}
          <Chip label="District" selected={draft.where === 'DISTRICT'} onPress={() => setDraft({ ...draft, where: 'DISTRICT', districtId: draft.districtId ?? (noClub ? (districts.data?.[0]?.id ?? null) : null) })} />
          {noClub ? null : <Chip label="All districts" selected={draft.where === 'ALL'} onPress={() => setDraft({ ...draft, where: 'ALL' })} />}
        </Row>
        {draft.where === 'DISTRICT' && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2), paddingTop: space(3) }}>
            {noClub ? null : <Chip label="My district" selected={!draft.districtId} onPress={() => setDraft({ ...draft, districtId: null })} />}
            {(districts.data ?? []).map((d) => (
              <Chip key={d.id} label={d.name} selected={draft.districtId === d.id} onPress={() => setDraft({ ...draft, districtId: d.id })} />
            ))}
          </ScrollView>
        )}
        <Txt v="labelSection" color={colors.contrast} style={{ marginTop: space(5), marginBottom: space(2) }}>
          When
        </Txt>
        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          {(
            [
              ['ANY', 'Any time'],
              ['TODAY', 'Today'],
              ['WEEK', 'This week'],
              ['WEEKEND', 'This weekend'],
              ['DATE', 'Pick a date'],
            ] as [When, string][]
          ).map(([v, l]) => (
            <Chip key={v} label={l} selected={draft.when === v} onPress={() => setDraft({ ...draft, when: v, date: v === 'DATE' ? draft.date ?? isoDay(new Date()) : null })} />
          ))}
        </Row>
        {draft.when === 'DATE' && (
          <View style={{ marginTop: space(3) }}>
            <DateField label="Date" value={draft.date} onChange={(d) => setDraft({ ...draft, date: d })} />
          </View>
        )}
        <Txt v="labelSection" color={colors.contrast} style={{ marginTop: space(5), marginBottom: space(2) }}>
          Type
        </Txt>
        <Row gap={2}>
          <Chip label="All" selected={draft.format === 'ALL'} onPress={() => setDraft({ ...draft, format: 'ALL' })} />
          <Chip label="In person" selected={draft.format === 'IN_PERSON'} onPress={() => setDraft({ ...draft, format: 'IN_PERSON' })} />
          <Chip label="Online" selected={draft.format === 'ONLINE'} onPress={() => setDraft({ ...draft, format: 'ONLINE' })} />
        </Row>
        <Row gap={3} style={{ marginTop: space(6) }}>
          <Button kind="outline" label="Reset" style={{ flex: 1 }} onPress={() => setDraft(DEFAULT)} />
          <Button
            label="Show results"
            style={{ flex: 1 }}
            onPress={() => {
              setFilters(draft);
              setSheet(false);
            }}
          />
        </Row>
      </Sheet>
    </SafeAreaView>
  );
}
