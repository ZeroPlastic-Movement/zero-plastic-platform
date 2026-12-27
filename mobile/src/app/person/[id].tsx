import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PersonPhoto } from '@/components/PersonPhoto';
import { TitleCard } from '@/components/TitleCard';
import { Button, Card, Chip, ErrorState, Field, H, Icon, ListRow, ListSkeleton, Row, Screen, SectionLabel, Sheet, Switch, Tag, TopBar, Txt, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { num, shortDate } from '@/lib/format';
import { colors, radius, space } from '@/lib/theme';
import type { FeedProfile } from '@/lib/types';
import { useApi } from '@/lib/useApi';

// A Volunteer you've met: photo, name, marks and projects. Never their phone, email or birthday.
export default function Person() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const res = useApi<FeedProfile>(`/users/me/feed/people/${id}`);
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(false);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/feed'));
  const p = res.data;

  if (!p)
    return (
      <Screen>
        <TopBar onBack={back} />
        {res.loading ? <ListSkeleton rows={4} h={120} /> : <ErrorState message={res.error?.message ?? 'Please try again.'} onRetry={res.reload} />}
      </Screen>
    );

  async function sayThanks() {
    setBusy(true);
    try {
      await api(`/users/me/feed/people/${id}/thanks`, { method: 'POST', body: { kind: 'THANKS' } });
      res.setData((d) => (d ? { ...d, thanks: { ...d.thanks, sent: true } } : d));
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen padded={false} edges={[]} onRefresh={res.refresh} refreshing={res.refreshing}>
      <PersonPhoto uri={p.imageUrl} name={p.name} style={{ width: '100%', height: 300 + insets.top }} />
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} style={[s.back, { top: insets.top + space(3) }]}>
        <Icon name="arrow-left" size={22} />
      </Pressable>
      <View style={{ paddingHorizontal: space(4), paddingTop: space(5), paddingBottom: space(6) }}>
        <H v="headingLg">{p.name}</H>
        <Row gap={2} style={{ marginTop: space(3), flexWrap: 'wrap' }}>
          <Tag label={p.level} tone="navy" />
          {p.verified ? <Tag label="Verified" tone="info" /> : null}
          {p.committeeWithYou ? <Tag label="On the committee with you" tone="info" /> : null}
          <Txt>
            You’ve met at {num(p.metAt)} {p.metAt === 1 ? 'project' : 'projects'}
          </Txt>
        </Row>

        <TitleCard titles={p.titles} />

        {p.thanks.sent ? (
          <Row gap={2} style={s.sent}>
            <Icon name="heart" size={18} color={colors.success} />
            <Txt v="bodyLgStrong" color={colors.success}>
              Thanks sent
            </Txt>
          </Row>
        ) : (
          <Button label={p.thanks.label} icon={<Icon name="heart" size={18} />} loading={busy} onPress={() => void sayThanks()} style={{ marginTop: space(4) }} />
        )}

        <Row gap={3} style={{ marginTop: space(4), alignItems: 'stretch' }}>
          <Stat value={num(Math.floor(p.marks))} label="volunteer marks" />
          <Stat value={num(p.projectCount)} label={p.projectCount === 1 ? 'project' : 'projects'} />
        </Row>

        <SectionLabel>Projects</SectionLabel>
        {p.projects.map((x) => (
          <ListRow key={x.key} title={x.title} subtitle={x.date ? shortDate(x.date) : undefined} right={x.youWereThere ? <Tag label="You were there" tone="success" /> : undefined} />
        ))}

        <Pressable accessibilityRole="button" onPress={() => setReporting(true)} style={s.report}>
          <Icon name="flag" size={18} color={colors.foreground} />
          <Txt v="bodyMdStrong">Report this profile</Txt>
        </Pressable>
      </View>
      <ReportSheet
        person={p}
        visible={reporting}
        onClose={() => setReporting(false)}
        onSent={(blocked) => {
          setReporting(false);
          toast(blocked ? `Report sent. You and ${p.name} no longer see each other in the Feed.` : 'Report sent. Thank you, we’ll look at it.');
          if (blocked) back();
        }}
      />
    </Screen>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <Card tone="white" style={{ flex: 1 }}>
      <Txt v="headingLg" color={colors.contrast}>
        {value}
      </Txt>
      <Txt v="bodySm" style={{ marginTop: space(1) }}>
        {label}
      </Txt>
    </Card>
  );
}

const REASONS = ['The photo isn’t of them', 'The photo or name is rude or unsafe', 'They bother me', 'Something else'];

function ReportSheet({ person, visible, onClose, onSent }: { person: FeedProfile; visible: boolean; onClose: () => void; onSent: (blocked: boolean) => void }) {
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState('');
  const [block, setBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsDetails = reason === 'Something else';

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await api(`/users/me/feed/people/${person.id}/report`, { method: 'POST', body: { reason: [reason, details.trim()].filter(Boolean).join('. '), block } });
      setReason(null);
      setDetails('');
      onSent(block);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet visible={visible} onClose={onClose} title="Report this profile">
      <Txt>What’s wrong? Only the ZeroPlastic national team reads this. {person.name} isn’t told.</Txt>
      <View style={s.reasons}>
        {REASONS.map((r) => (
          <Chip key={r} label={r} selected={reason === r} onPress={() => setReason(r)} />
        ))}
      </View>
      <Field label="Tell us more" optional={!needsDetails} value={details} onChangeText={setDetails} multiline maxLength={400} error={error} />
      <Row gap={3} style={{ marginBottom: space(5) }}>
        <View style={{ flex: 1 }}>
          <Txt v="bodyLgStrong" color={colors.contrast}>
            Block them too
          </Txt>
          <Txt v="bodySm" style={{ marginTop: 2 }}>
            You won’t see each other in the Feed. You can undo this in Feed settings.
          </Txt>
        </View>
        <Switch label="Block them too" on={block} onChange={setBlock} />
      </Row>
      <Button label="Send report" loading={busy} disabled={!reason || (needsDetails && details.trim().length < 3)} onPress={() => void send()} />
    </Sheet>
  );
}

const s = StyleSheet.create({
  back: { position: 'absolute', left: space(4), width: 44, height: 44, borderRadius: radius.full, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  sent: { marginTop: space(4), minHeight: 52, borderRadius: radius.md, borderWidth: 1, borderColor: colors.success, backgroundColor: colors.successLight, justifyContent: 'center' },
  report: { flexDirection: 'row', alignItems: 'center', gap: space(2), minHeight: 48, marginTop: space(4), alignSelf: 'flex-start' },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2), marginVertical: space(4) },
});
