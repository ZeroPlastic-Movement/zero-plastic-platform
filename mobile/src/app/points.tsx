import { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { OldAppHistory } from '@/components/OldAppHistory';
import { Banner, Button, Card, Empty, ErrorState, Icon, type IconName, ListSkeleton, ProgressBar, Row, Screen, SectionLabel, Segmented, Tag, TopBar, Txt, useToast } from '@/components/ui';
import { openPdf } from '@/lib/download';
import { duration, monthLabel, num, shortDate } from '@/lib/format';
import { colors, space } from '@/lib/theme';
import type { Points } from '@/lib/types';
import { useApi } from '@/lib/useApi';

/** One line of "Where they come from". */
function Part({ icon, title, body, value }: { icon: IconName; title: string; body: string; value: number }) {
  return (
    <Row gap={3} style={{ paddingVertical: space(3), borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <Icon name={icon} size={22} color={colors.success} />
      <View style={{ flex: 1, gap: 4 }}>
        <Txt v="bodyLgStrong" color={colors.contrast}>
          {title}
        </Txt>
        <Txt v="bodySm" color={colors.mutedForeground}>
          {body}
        </Txt>
      </View>
      <Txt v="headingSm" color={colors.contrast}>
        {num(value)}
      </Txt>
    </Row>
  );
}

function Breakdown({ b }: { b: NonNullable<Points['breakdown']> }) {
  const earlier = b.oldApp + b.earlierThisApp;
  const from = b.oldApp && b.earlierThisApp ? `. ${num(b.oldApp)} from the old app, ${num(b.earlierThisApp)} from this app` : b.oldApp ? ', from the old app' : '';
  return (
    <>
      <SectionLabel>Where they come from</SectionLabel>
      <Part icon="clock" title="Participation marks" body="1 minute at a project = 1 mark" value={b.participation} />
      <Part icon="star" title="Contribution marks" body="For your work on organizing committees" value={b.contribution} />
      {b.extra ? <Part icon="plus-circle" title="Extra marks" body="Added by hand by your Coordinator or above" value={b.extra} /> : null}
      {earlier ? <Part icon="archive" title="Earlier marks" body={`Kept exactly as recorded${from}`} value={earlier} /> : null}
    </>
  );
}

// My Volunteer Marks (Journey 6): Marks tab and History tab.
export default function PointsScreen() {
  const toast = useToast();
  const [tab, setTab] = useState<'LEVELS' | 'HISTORY'>(useLocalSearchParams<{ tab?: string }>().tab === 'history' ? 'HISTORY' : 'LEVELS');
  const { data: p, error, loading, reload, refresh, refreshing } = useApi<Points>('/users/me/points?oldApp=apart');
  const [downloading, setDownloading] = useState(false);

  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <TopBar title="My Volunteer Marks" />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'LEVELS', label: 'Marks' },
          { value: 'HISTORY', label: 'History' },
        ]}
      />
      <View style={{ height: space(4) }} />
      {loading ? (
        <ListSkeleton rows={4} />
      ) : error || !p ? (
        <ErrorState message={error?.message ?? ''} onRetry={reload} />
      ) : tab === 'LEVELS' ? (
        <>
          <Card>
            <Txt v="labelCard" color={colors.contrast}>
              TOTAL MARKS
            </Txt>
            <Txt v="displayMd" color={colors.contrast} style={{ marginTop: space(2) }}>
              {num(p.points)}
            </Txt>
            <Txt v="bodyLgStrong" color={colors.contrast} style={{ marginTop: space(1) }}>
              {p.level.name}
            </Txt>
            {p.nextLevel ? (
              <>
                <View style={{ marginVertical: space(3) }}>
                  <ProgressBar percent={(p.points / p.nextLevel.min) * 100} track={colors.surface} />
                </View>
                <Txt v="bodySm">
                  {num(p.nextLevel.pointsToGo)} marks to {p.nextLevel.name}
                </Txt>
              </>
            ) : null}
            {p.pendingPoints > 0 && (
              <Txt v="bodySm" color={colors.warning} style={{ marginTop: space(2) }}>
                +{num(p.pendingPoints)} pending until reports are reviewed
              </Txt>
            )}
          </Card>
          {p.breakdown ? <Breakdown b={p.breakdown} /> : null}
          <Row gap={3} style={{ marginTop: space(5) }}>
            <Card tone="white" style={{ flex: 1 }}>
              <Txt v="labelCard" color={colors.contrast}>
                VERIFIED HOURS
              </Txt>
              <Txt v="headingLg" color={colors.contrast} style={{ marginTop: space(2) }}>
                {num(p.hours)}
              </Txt>
            </Card>
            <Card tone="white" style={{ flex: 1 }}>
              <Txt v="labelCard" color={colors.contrast}>
                PROJECTS
              </Txt>
              <Txt v="headingLg" color={colors.contrast} style={{ marginTop: space(2) }}>
                {num(p.projects)}
              </Txt>
            </Card>
          </Row>
          <SectionLabel>Certificate</SectionLabel>
          <Card tone="white">
            <Row gap={3}>
              <Icon name={p.certificate.unlocked ? 'award' : 'lock'} size={24} color={p.certificate.unlocked ? colors.success : colors.mutedForeground} />
              <View style={{ flex: 1 }}>
                <Txt v="bodyLgStrong" color={colors.contrast}>
                  {p.certificate.unlocked
                    ? 'Your certificate is ready'
                    : p.certificate.withdrawn
                      ? `Withdrawn: back at ${num(p.certificate.points)} marks`
                      : `Unlocks at ${num(p.certificate.points)} marks`}
                </Txt>
                {p.certificate.number ? (
                  <Txt v="bodySm" color={colors.mutedForeground}>
                    {p.certificate.number}
                    {p.certificate.issuedAt ? ` · ${shortDate(p.certificate.issuedAt)}` : ''}
                  </Txt>
                ) : null}
              </View>
            </Row>
            {p.certificate.unlocked && p.certificate.needsStudentVerification ? (
              <View style={{ marginTop: space(3) }}>
                <Banner tone="warning" title="Verify your student profile first" body="To download your certificate, verify that you study at your university: with your university email or student ID number." />
                <Button small label="Verify student profile" onPress={() => router.push('/verify-student')} />
              </View>
            ) : null}
            {p.certificate.unlocked && p.certificate.name ? (
              <View style={{ marginTop: space(3) }}>
                <Txt v="bodySm" color={colors.mutedForeground}>
                  Name on your certificate
                </Txt>
                <Txt v="bodyLgStrong" color={colors.contrast}>
                  {p.certificate.name}
                </Txt>
                <Button small kind="outline" label="Change name" style={{ marginTop: space(3) }} onPress={() => router.push('/profile-edit')} />
              </View>
            ) : null}
            {p.certificate.unlocked && !p.certificate.needsStudentVerification && (
              <Button
                small
                label="Download certificate"
                style={{ marginTop: space(3) }}
                loading={downloading}
                onPress={async () => {
                  setDownloading(true);
                  await openPdf('/users/me/certificate', 'Zero-Plastic-certificate.pdf').catch((e: Error) => toast(e.message, 'error'));
                  setDownloading(false);
                }}
              />
            )}
          </Card>
          <SectionLabel>Levels</SectionLabel>
          {p.levels.map((l, i) => (
            <Row key={l.key} gap={3} style={{ paddingVertical: space(3), borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <Icon name={l.reached ? 'check-circle' : 'circle'} size={20} color={l.reached ? colors.success : colors.mutedForeground} />
              <Txt v="bodyLgStrong" color={colors.contrast} style={{ flex: 1 }}>
                {l.name}
              </Txt>
              <Txt v="bodyMd">{l.min === 0 ? 'Start' : `${num(l.min)}${i === p.levels.length - 1 ? '+' : ''} marks`}</Txt>
            </Row>
          ))}
        </>
      ) : p.history.length === 0 && p.oldApp?.items.length ? null : p.history.length === 0 ? (
        <Empty
          icon="star"
          title="No marks yet"
          body="Join a project to earn marks. Marks are added after your leader’s report is reviewed."
          action={<Button kind="outline" label="Find a project" onPress={() => router.push('/(tabs)/projects')} />}
        />
      ) : (
        p.history.map((m) => (
          <View key={m.month}>
            <SectionLabel right={<Txt v="bodyMdStrong" color={colors.contrast}>{num(m.points)} marks</Txt>}>{monthLabel(m.month)}</SectionLabel>
            {m.items.map((it) => (
              <Row key={it.id} gap={3} style={{ paddingVertical: space(3), borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Txt v="bodyLgStrong" color={colors.contrast} lines={2}>
                    {it.title}
                  </Txt>
                  <Txt v="bodySm" color={colors.mutedForeground}>
                    {shortDate(it.date)} · {it.clubName}
                    {it.minutes ? ` · ${duration(it.minutes)}` : ''}
                  </Txt>
                  {it.participation != null ? (
                    <Txt v="bodySm">
                      {num(it.participation)} participation
                      {it.contribution ? ` + ${num(it.contribution)} contribution` : ''}
                      {it.contribution && it.committee ? ` (${it.committee.title}, ${it.committee.rating}/5)` : ''}
                    </Txt>
                  ) : null}
                  {it.reason ? <Txt v="bodySm">{it.reason}</Txt> : null}
                  {it.status === 'SUSPENDED' ? (
                    <Txt v="bodySm" color={colors.error}>
                      Project suspended, marks taken back{it.suspendReason ? `: ${it.suspendReason}` : ''}
                    </Txt>
                  ) : null}
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Txt v="bodyLgStrong" color={it.status === 'SUSPENDED' ? colors.error : colors.contrast}>
                    {it.status === 'SUSPENDED' ? '−' : '+'}
                    {num(it.points)}
                  </Txt>
                  <Tag
                    label={it.status === 'SUSPENDED' ? 'Suspended' : it.status === 'PENDING' ? 'Pending' : 'Added'}
                    tone={it.status === 'SUSPENDED' ? 'error' : it.status === 'PENDING' ? 'amber' : 'success'}
                  />
                </View>
              </Row>
            ))}
          </View>
        ))
      )}
      {p && !error && tab === 'HISTORY' ? <OldAppHistory oldApp={p.oldApp} /> : null}
    </Screen>
  );
}
