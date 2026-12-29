import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { AutoCheckOutPopup } from '@/components/AutoCheckOutPopup';
import { ProjectCard } from '@/components/ProjectCard';
import { type ShareClose, ShareLevelPopup } from '@/components/ShareLevelPopup';
import { WelcomeBonusPopup } from '@/components/WelcomeBonusPopup';
import {
  Avatar,
  Banner,
  Button,
  Card,
  Empty,
  GemIcon,
  Icon,
  LinkText,
  NotificationBell,
  Popup,
  ProgressBar,
  Row,
  Screen,
  SectionLabel,
  Skeleton,
  Txt,
  useToast,
} from '@/components/ui';
import { api } from '@/lib/api';
import { CLUB_TYPE, clubLine, withoutClub } from '@/lib/club';
import { openPdf } from '@/lib/download';
import { isToday, num, time, timer } from '@/lib/format';
import { emailAsked, useSession } from '@/lib/session';
import { markShareSeen } from '@/lib/share';
import { secure } from '@/lib/storage';
import { colors, radius, space } from '@/lib/theme';
import type { Gems, MyProjectItem, Notification, Points, Project, ShareInfo } from '@/lib/types';
import { useApi } from '@/lib/useApi';

// Home tab (Volunteer - Dashboard and its "today", "checked in" and "points approved" states).
export default function Home() {
  const { me, club, reload } = useSession();
  const toast = useToast();
  const { width } = useWindowDimensions();
  const points = useApi<Points>('/users/me/points');
  const gems = useApi<Gems>('/gems');
  const upcoming = useApi<Project[]>('/projects', { when: 'UPCOMING' });
  const mine = useApi<{ items: MyProjectItem[] }>('/users/me/projects', { when: 'UPCOMING' });
  const notes = useApi<{ items: Notification[]; unread: number }>('/notifications');
  const share = useApi<ShareInfo>('/users/me/share');
  const [closedNotes, setClosedNotes] = useState<string[]>([]);
  const [certClosed, setCertClosed] = useState(false);
  const [welcomeClosed, setWelcomeClosed] = useState(false);
  const welcome = !welcomeClosed && gems.data?.welcomeBonus?.showPopup ? gems.data.welcomeBonus : null;
  // One popup at a time: the welcome bonus first.
  const certPopup = !welcome && !!points.data?.certificate.showPopup && !certClosed;
  const [shareClosed, setShareClosed] = useState<string | null>(null);
  // After those two, and only once they are known, so it never comes up under another popup.
  const shareDue = !!gems.data && !!points.data && !welcome && !certPopup && !!share.data?.popup && share.data.popup.level !== shareClosed;
  // Without a photo it asks for one, once per level on this phone. "Not now" keeps the pop-up for when there is a photo.
  const askedKey = me ? `zp.photoAsked.${me.id}` : null;
  const [photoAsked, setPhotoAsked] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (askedKey) void secure.get(askedKey).then(setPhotoAsked, () => setPhotoAsked(null));
  }, [askedKey]);
  const sharePopup = shareDue && (!share.data?.addPhoto || (photoAsked !== undefined && photoAsked !== share.data.popup?.level));
  const [downloading, setDownloading] = useState(false);
  // Apple's hidden email: offered until it is added or closed (remembered on this phone).
  const [emailOffer, setEmailOffer] = useState(false);
  const emailFor = me?.needsEmail ? me.id : null;
  useFocusEffect(
    useCallback(() => {
      if (!emailFor) return setEmailOffer(false);
      void emailAsked.get(emailFor).then((asked) => setEmailOffer(!asked));
    }, [emailFor]),
  );

  const refreshing = points.refreshing || upcoming.refreshing;
  const refresh = () => {
    void reload();
    points.refresh();
    share.refresh();
    gems.refresh();
    upcoming.refresh();
    mine.refresh();
    notes.refresh();
  };

  // "Happening today": a project I'm going to today, or one I'm checked in to right now.
  const today = (mine.data?.items ?? []).find(
    (p) => p.rsvp === 'GOING' && p.status !== 'CANCELLED' && p.status !== 'SUSPENDED' && (isToday(p.startAt) || (p.attendance?.checkedInAt && !p.attendance.checkedOutAt)),
  );
  const checkedIn = today?.attendance?.checkedInAt && !today.attendance.checkedOutAt ? today.attendance.checkedInAt : null;
  const pointsNote = (notes.data?.items ?? []).find((n) => n.type === 'POINTS_ADDED' && !n.read && !closedNotes.includes(n.id));
  const openHistory = () => router.push('/points?tab=history');

  // Goes away at once; the API remembers it as read, so it stays away on the next open too.
  function closePointsNote(id: string) {
    setClosedNotes((ids) => [...ids, id]);
    notes.setData((d) => (d ? { ...d, unread: Math.max(0, d.unread - 1), items: d.items.map((n) => (n.id === id ? { ...n, read: true } : n)) } : d));
    void api(`/notifications/${id}/read`, { method: 'POST' }).catch(() => {});
  }

  async function downloadCertificate() {
    // University club Volunteers verify their student profile before downloading.
    if (points.data?.certificate.needsStudentVerification) {
      toast('Verify your student profile first to download your certificate');
      router.push('/verify-student');
      return;
    }
    setDownloading(true);
    try {
      await openPdf('/users/me/certificate', 'Zero-Plastic-certificate.pdf');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setDownloading(false);
    }
  }

  async function closeWelcome(seeWays: boolean) {
    setWelcomeClosed(true);
    await api('/gems/welcome/seen', { method: 'POST' }).catch(() => {});
    if (seeWays) router.push('/gem-table');
  }

  function closeSharePopup(how: ShareClose) {
    const level = share.data?.popup?.level;
    if (!level) return;
    if (share.data?.addPhoto) {
      // No photo yet, or one was just saved and its picture comes on the next open.
      if (how === 'later') {
        setPhotoAsked(level);
        if (askedKey) void secure.set(askedKey, level).catch(() => {});
      } else setShareClosed(level);
      return;
    }
    setShareClosed(level);
    markShareSeen(level);
    if (how === 'share') router.push({ pathname: '/share', params: { card: 'level' } });
  }

  async function closeCertPopup() {
    setCertClosed(true);
    await api('/users/me/certificate/seen', { method: 'POST' }).catch(() => {});
  }

  const p = points.data;
  const target = p?.nextLevel?.min ?? p?.level.min ?? 500;
  const cardWidth = Math.min(width - space(10), 380);

  return (
    <Screen onRefresh={refresh} refreshing={refreshing} padded={false}>
      <View style={{ paddingHorizontal: space(4) }}>
        <Row style={{ paddingVertical: space(4) }} gap={3}>
          <Pressable
            onPress={() => router.push('/profile')}
            accessibilityRole="button"
            accessibilityLabel={`${me?.profile?.name ?? 'Volunteer'}, open your profile`}
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space(3) }}
          >
            <Avatar uri={me?.profile?.imageUrl} verified={me?.verified} name={me?.profile?.name} size={52} />
            <View style={{ flex: 1 }}>
              <Txt v="headingMd" color={colors.contrast} lines={1}>
                {me?.profile?.name ?? 'Volunteer'}
              </Txt>
              <Txt v="bodySm" color={colors.info} lines={1} style={{ marginTop: 2 }}>
                {clubLine(club)}
              </Txt>
            </View>
          </Pressable>
          <NotificationBell unread={notes.data?.unread ?? 0} onPress={() => router.push('/notifications')} />
        </Row>

        {club?.state === 'SUSPENDED' && (
          <View style={{ marginBottom: space(4) }}>
            <Banner tone="error" title="Your account is suspended" body="You can look around, but you can't join projects or claim gems. Contact your club's leaders." />
          </View>
        )}

        {today && (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/project/[id]', params: { id: today.id } })}
            style={[s.strip, checkedIn ? { backgroundColor: colors.primary } : null]}
          >
            <Icon name={checkedIn ? 'activity' : 'calendar'} size={22} color={checkedIn ? colors.primaryForeground : colors.white} />
            <View style={{ flex: 1 }}>
              <Txt v="bodySmStrong" color={checkedIn ? colors.primaryForeground : colors.primary}>
                {checkedIn ? 'CHECKED IN' : 'HAPPENING TODAY'}
              </Txt>
              <Txt v="bodyLgStrong" color={checkedIn ? colors.primaryForeground : colors.white} lines={1} style={{ marginTop: 2 }}>
                {today.title}
              </Txt>
            </View>
            {checkedIn ? <LiveTimer from={checkedIn} /> : <Txt v="bodyMdStrong" color={colors.white}>{time(today.startAt)}</Txt>}
            <Icon name="chevron-right" size={20} color={checkedIn ? colors.primaryForeground : colors.white} />
          </Pressable>
        )}

        {pointsNote && (
          <View style={{ marginBottom: space(4) }}>
            <Banner
              tone="success"
              title={pointsNote.title}
              body={pointsNote.body ?? 'Tap to see your points history.'}
              onPress={() => {
                closePointsNote(pointsNote.id);
                openHistory();
              }}
              onClose={() => closePointsNote(pointsNote.id)}
            />
          </View>
        )}

        {emailOffer && me && (
          <View style={{ marginBottom: space(4) }}>
            <Banner
              tone="info"
              title="Add your usual email"
              body="Apple hid it from us. With it we can find your points from the old app."
              onPress={() => router.push('/add-email')}
              onClose={() => {
                setEmailOffer(false);
                void emailAsked.set(me.id);
              }}
            />
          </View>
        )}

        {/* Points card */}
        {points.loading ? (
          <Skeleton h={168} r={radius.lg} />
        ) : p ? (
          // The gradient is only a background, and the links are not inside another button, so every tap reaches its own target.
          <View style={s.pointsCard}>
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              <LinearGradient colors={[colors.gradientStart, colors.gradientEnd]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1 }} />
            </View>
            <Pressable accessibilityRole="button" onPress={() => router.push('/points')}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt v="labelCard" color={colors.contrast}>
                  POINTS
                </Txt>
                <Icon name="star" size={22} />
              </Row>
              <Row style={{ alignItems: 'flex-end', marginTop: space(3) }} gap={1}>
                <Txt v="displayMd" color={colors.contrast}>
                  {num(p.points)}
                </Txt>
                <Txt v="headingSm" color={colors.contrast} style={{ marginBottom: 6 }}>
                  / {num(target)}
                </Txt>
                <View style={{ flex: 1 }} />
                <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginBottom: 8 }}>
                  {p.level.name}
                </Txt>
              </Row>
              <View style={{ marginTop: space(2) }}>
                <ProgressBar percent={p.nextLevel ? (p.points / p.nextLevel.min) * 100 : 100} />
              </View>
              {p.pendingPoints > 0 && (
                <Txt v="bodySm" color={colors.contrast} style={{ marginTop: space(2) }}>
                  +{num(p.pendingPoints)} pending until reports are reviewed
                </Txt>
              )}
            </Pressable>
            <Row style={{ marginTop: space(1), justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <LinkText label="Your points history" onPress={openHistory} style={s.cardLink} />
              {p.certificate.unlocked && <LinkText label="Certificate" icon="download" busy={downloading} onPress={downloadCertificate} style={s.cardLink} />}
            </Row>
          </View>
        ) : null}

        <Row gap={3} style={{ marginTop: space(3), alignItems: 'stretch' }}>
          <Card tone="white" fill onPress={() => router.push('/gems')}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt v="labelCard" color={colors.contrast}>
                GEMS
              </Txt>
              <GemIcon size={22} />
            </Row>
            <Row style={{ alignItems: 'flex-end', flexWrap: 'wrap', marginTop: space(2) }} gap={1}>
              <Txt v="headingLg" color={colors.contrast}>
                {gems.data ? num(gems.data.totalGems) : '–'}
              </Txt>
              <Txt v="bodySm" color={colors.mutedForeground} style={{ marginBottom: 3 }}>
                collected
              </Txt>
            </Row>
            <View style={{ marginTop: space(3) }}>
              <LinkText label="View gems" onPress={() => router.push('/gems')} />
            </View>
          </Card>
          <Card tone="white" fill onPress={() => router.push('/points')}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt v="labelCard" color={colors.contrast}>
                HOURS
              </Txt>
              <Icon name="clock" size={22} />
            </Row>
            <Row style={{ alignItems: 'flex-end', flexWrap: 'wrap', marginTop: space(2) }} gap={1}>
              <Txt v="headingLg" color={colors.contrast}>
                {p ? num(p.hours) : '–'}
              </Txt>
              <Txt v="bodySm" color={colors.mutedForeground} style={{ marginBottom: 3 }}>
                volunteered
              </Txt>
            </Row>
            <View style={{ marginTop: space(3) }}>
              <LinkText label="View breakdown" onPress={() => router.push('/points')} />
            </View>
          </Card>
        </Row>

        {club?.current ? (
          <View style={{ marginTop: space(3) }}>
            <Card tone="white" onPress={() => router.push('/club')}>
              <Row gap={3}>
                <View style={s.clubIcon}>
                  <Icon name={CLUB_TYPE[club.current.clubType].icon} size={24} />
                </View>
                <View style={{ flex: 1 }}>
                  <Txt v="labelCard" color={colors.contrast}>
                    MY CLUB
                  </Txt>
                  <Txt v="bodyLgStrong" color={colors.contrast} style={{ marginTop: space(2) }}>
                    {club.current.clubName}
                  </Txt>
                  <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: 2 }}>
                    Leaders, stats and contacts
                  </Txt>
                </View>
                <Icon name="chevron-right" size={20} color={colors.mutedForeground} />
              </Row>
            </Card>
          </View>
        ) : withoutClub(club) ? (
          <View style={{ marginTop: space(3) }}>
            <Card tone="white" onPress={() => router.push('/change-club')}>
              <Row gap={3}>
                <View style={s.clubIcon}>
                  <Icon name={club?.schoolRequest ? 'clock' : 'users'} size={24} />
                </View>
                <View style={{ flex: 1 }}>
                  <Txt v="bodyLgStrong" color={colors.contrast}>
                    {club?.schoolRequest ? 'Your school’s club isn’t open yet' : 'Want to join a club?'}
                  </Txt>
                  <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: 2 }}>
                    {club?.schoolRequest ? 'We’ll tell you when it opens. You can join any project meanwhile.' : 'You can join any project. A club adds leaders and friends.'}
                  </Txt>
                </View>
                <Icon name="chevron-right" size={20} color={colors.mutedForeground} />
              </Row>
            </Card>
          </View>
        ) : null}

        <SectionLabel right={<LinkText label="View all" onPress={() => router.push('/projects')} />}>{withoutClub(club) ? 'Upcoming projects' : me?.profile?.interestClub ? 'Upcoming for you' : 'Upcoming in your club'}</SectionLabel>
      </View>

      {upcoming.loading ? (
        <View style={{ paddingHorizontal: space(4) }}>
          <Skeleton h={300} r={radius.lg} />
        </View>
      ) : (upcoming.data ?? []).length === 0 ? (
        <Empty icon="calendar" title="No upcoming projects yet" body={withoutClub(club) ? 'When a club posts a project, it shows here.' : 'When your club posts a project, it shows here. You can also join other clubs’ projects.'} action={<Button kind="outline" label="Find projects" onPress={() => router.push('/projects')} />} />
      ) : (
        <FlatList
          horizontal
          data={upcoming.data ?? []}
          keyExtractor={(x) => x.id}
          showsHorizontalScrollIndicator={false}
          snapToInterval={cardWidth + space(3)}
          decelerationRate="fast"
          contentContainerStyle={{ paddingHorizontal: space(4), gap: space(3), paddingBottom: space(6) }}
          renderItem={({ item }) => (
            <ProjectCard
              project={item}
              width={cardWidth}
              footer={
                item.status !== 'CANCELLED' ? (
                  <Button
                    small
                    kind={item.myRsvp === 'GOING' || item.status !== 'APPROVED' || item.rsvpClosed ? 'outline' : 'primary'}
                    label={item.myRsvp === 'GOING' ? 'Going' : item.status === 'APPROVED' && !item.rsvpClosed ? "I'm going" : 'View project'}
                    style={{ marginTop: space(2) }}
                    onPress={() => router.push({ pathname: '/project/[id]', params: { id: item.id } })}
                  />
                ) : null
              }
            />
          )}
        />
      )}

      <Popup visible={certPopup} onClose={closeCertPopup} icon="award" title="Congratulations!" body={`You reached ${num(p?.certificate.points ?? 500)} points and unlocked your Certificate of achievement.${p?.certificate.name ? ` It prints the name ${p.certificate.name}. You can change it in Edit profile.` : ''}`}>
        <Button
          label="Download certificate"
          loading={downloading}
          onPress={async () => {
            await downloadCertificate();
            await closeCertPopup();
          }}
        />
        <Button kind="ghost" label="Later" onPress={closeCertPopup} />
      </Popup>
      {welcome && <WelcomeBonusPopup gems={welcome.gems} onClose={closeWelcome} />}
      {sharePopup && <ShareLevelPopup share={share.data!} onShare={(s) => share.setData(() => s)} fallback={<AutoCheckOutPopup />} onClose={closeSharePopup} />}
      {!welcome && !certPopup && !sharePopup && <AutoCheckOutPopup />}
    </Screen>
  );
}

function LiveTimer({ from }: { from: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <Txt v="bodyLgStrong" color={colors.primaryForeground}>
      {timer(from, now)}
    </Txt>
  );
}

const s = StyleSheet.create({
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3),
    backgroundColor: colors.brandDark,
    padding: space(4),
    borderRadius: radius.lg,
    marginBottom: space(4),
  },
  pointsCard: { borderRadius: radius.lg, overflow: 'hidden', paddingHorizontal: space(4), paddingTop: space(4), paddingBottom: space(1) },
  clubIcon: { width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  cardLink: { minHeight: 44, justifyContent: 'center' },
});
