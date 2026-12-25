import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProjectCover, rsvpOf } from '@/components/ProjectCard';
import {
  Avatar,
  Banner,
  BottomBar,
  Button,
  Card,
  Chip,
  ErrorState,
  Field,
  H,
  Icon,
  LinkText,
  Meta,
  Popup,
  Row,
  SectionLabel,
  Sheet,
  Skeleton,
  Tag,
  Txt,
  useToast,
} from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { dayDate, duration, num, organiserName, time, timer } from '@/lib/format';
import { useSession } from '@/lib/session';
import { colors, radius, space } from '@/lib/theme';
import type { ProjectDetails } from '@/lib/types';
import { useApi } from '@/lib/useApi';

const CANCEL_REASONS: Record<string, string> = {
  WEATHER: 'Bad weather',
  LOW_TURNOUT: 'Not enough Volunteers',
  PERMIT: 'Permit or venue problem',
  SAFETY: 'Safety concern',
  OTHER: 'Other reason',
};

function metres(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6_371_000;
  const r = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}
const distanceLabel = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);

// Project details: RSVP (Journey 3), event day check-in / check-out (Journey 4) and after the project (Journey 5).
export default function ProjectScreen() {
  const { id, feedback: openFeedback } = useLocalSearchParams<{ id: string; feedback?: string }>();
  const { club } = useSession();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { data: p, error, loading, reload, setData } = useApi<ProjectDetails>(`/projects/${id}`);
  const [goingSheet, setGoingSheet] = useState(false);
  const [cantGoSheet, setCantGoSheet] = useState(false);
  const [earlySheet, setEarlySheet] = useState(false);
  const [feedbackSheet, setFeedbackSheet] = useState(openFeedback === '1');
  const [checkedOutPopup, setCheckedOutPopup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checkInError, setCheckInError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const suspended = club?.state === 'SUSPENDED';

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // ---- location for check-in ----
  const [perm, setPerm] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const [here, setHere] = useState<{ lat: number; lng: number; accuracy: number | null } | null>(null);
  // Trail projects also watch the location after check-in, to guide the Volunteer to the finish.
  const trail = !!p?.separateCheckOut && !!p.checkOutPoint;
  const walking = trail && !!p?.myAttendance?.checkedInAt && !p.myAttendance.checkedOutAt && p.canCheckOut;
  const watching = !!p && p.format === 'IN_PERSON' && (p.canCheckIn || walking) && !suspended;
  useEffect(() => {
    if (!watching) return;
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    (async () => {
      const cur = await Location.getForegroundPermissionsAsync();
      if (cancelled) return;
      setPerm(cur.granted ? 'granted' : 'denied');
      if (!cur.granted) return;
      sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 5, timeInterval: 5000 }, (pos) =>
        setHere({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      );
    })().catch(() => setPerm('denied'));
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [watching, perm]);

  const zone = useMemo(() => {
    if (!p) return null;
    const sites = p.sites.length
      ? p.sites
      : p.latitude != null && p.longitude != null
        ? [{ id: 'main', name: p.locationName ?? 'Project', latitude: p.latitude, longitude: p.longitude, checkInRadiusM: p.checkInRadiusM ?? 150 }]
        : [];
    if (!here || !sites.length) return { sites, nearest: null as null | { name: string; distance: number; radius: number } };
    const measured = sites.map((s) => ({ name: s.name, radius: s.checkInRadiusM, distance: metres(here.lat, here.lng, s.latitude, s.longitude) }));
    const inside = measured.find((m) => m.distance <= m.radius);
    return { sites, nearest: inside ?? measured.sort((a, b) => a.distance - b.distance)[0] };
  }, [p, here]);
  const inside = !!zone?.nearest && zone.nearest.distance <= zone.nearest.radius;
  // Trail: how far the finish point is.
  const finish = useMemo(() => {
    const f = p?.checkOutPoint;
    if (!trail || !f || f.latitude == null || f.longitude == null) return null;
    const distance = here ? metres(here.lat, here.lng, f.latitude, f.longitude) : null;
    return { name: f.name ?? 'the finish', lat: f.latitude, lng: f.longitude, radius: f.radiusM ?? 200, distance };
  }, [p, here, trail]);

  async function checkIn() {
    setCheckInError(null);
    setBusy(true);
    try {
      const pos: { lat: number; lng: number; accuracy: number | null } = here ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).then((x) => ({ lat: x.coords.latitude, lng: x.coords.longitude, accuracy: x.coords.accuracy })));
      const r = await api<Partial<ProjectDetails>>(`/projects/${id}/check-in`, { method: 'POST', body: { latitude: pos.lat, longitude: pos.lng } });
      setData((d) => (d ? { ...d, ...r } : d));
      toast('You’re checked in. Have a great project!');
      void reload();
    } catch (e) {
      // No GPS fix (weak signal) is not an API error: show the design's message.
      setCheckInError(e instanceof ApiError ? e.message : 'Weak GPS signal. Couldn’t find your location. Try again, or ask your leader to mark you.');
    } finally {
      setBusy(false);
    }
  }

  async function checkOut(confirmEarly: boolean) {
    setBusy(true);
    try {
      let body: Record<string, unknown> = { confirmEarly };
      if (trail) {
        // Trail: check-out only counts at the finish point, so send where the Volunteer is.
        const pos: { lat: number; lng: number } = here ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).then((x) => ({ lat: x.coords.latitude, lng: x.coords.longitude })));
        body = { latitude: pos.lat, longitude: pos.lng };
      }
      const r = await api<Partial<ProjectDetails>>(`/projects/${id}/check-out`, { method: 'POST', body });
      setData((d) => (d ? { ...d, ...r } : d));
      setEarlySheet(false);
      setCheckedOutPopup(true);
      void reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'CONFIRM_EARLY_CHECK_OUT') setEarlySheet(true);
      else toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  if (loading)
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background, padding: space(4), gap: space(4) }}>
        <Skeleton h={220} r={radius.lg} />
        <Skeleton h={28} w="80%" />
        <Skeleton h={16} w="60%" />
        <Skeleton h={80} r={radius.lg} />
        <Skeleton h={120} />
      </SafeAreaView>
    );
  if (error || !p)
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        <ErrorState message={error?.message ?? 'Project not found'} onRetry={reload} />
        <Button kind="ghost" label="Go back" onPress={() => router.back()} />
      </SafeAreaView>
    );

  const rsvp = rsvpOf(p);
  const going = rsvp === 'GOING';
  const cancelled = p.status === 'CANCELLED';
  const online = p.format === 'ONLINE';
  const started = now >= new Date(p.startAt).getTime();
  const ended = now >= new Date(p.endAt).getTime() || p.status === 'COMPLETED';
  const att = p.myAttendance;
  const checkedIn = !!att?.checkedInAt && !att.checkedOutAt;
  const checkedOut = !!att?.checkedOutAt;
  const minuteMarks = (p.markingPolicy ?? 1) >= 2;
  const fullPoints = minuteMarks ? p.durationMinutes : p.fixedPoints ?? Math.round((p.durationMinutes / 60) * 10);
  const joinOpen = online && going && !!p.joinOpensAt && now >= new Date(p.joinOpensAt).getTime() && !ended;

  // ---- bottom bar ----
  let bar: React.ReactNode;
  if (p.status === 'SUSPENDED') {
    bar = (
      <Banner
        tone="error"
        title="This project was suspended"
        body={`The District Director suspended it, and the points it gave were taken back.${p.suspendReason ? ` Reason: ${p.suspendReason}` : ''}`}
      />
    );
  } else if (cancelled) {
    bar = <Banner tone="error" title="This project was cancelled" body="RSVP is closed." />;
  } else if (suspended) {
    bar = <Banner tone="error" title="Your account is suspended" body="You can't RSVP or check in. Contact your club's leaders." />;
  } else if (online) {
    if (ended) bar = <Txt v="bodyLgStrong" color={colors.white}>This project has ended</Txt>;
    else if (!going)
      bar = (
        <DateAndAction p={p}>
          <Button label={p.canRsvp ? "I'm going" : 'RSVP closed'} disabled={!p.canRsvp} onPress={() => setGoingSheet(true)} style={{ minWidth: 150 }} />
        </DateAndAction>
      );
    else
      bar = (
        <View style={{ gap: space(3) }}>
          <Row gap={3}>
            <Button
              kind="outline"
              label="Copy link"
              icon={<Icon name="copy" size={16} />}
              style={{ flex: 1 }}
              disabled={!p.meetingUrl}
              onPress={async () => {
                if (p.meetingUrl) await Clipboard.setStringAsync(p.meetingUrl);
                toast('Meeting link copied');
              }}
            />
            <Button label="Join now" style={{ flex: 1 }} disabled={!joinOpen || !p.meetingUrl} onPress={() => p.meetingUrl && Linking.openURL(p.meetingUrl)} />
          </Row>
          {!joinOpen && (
            <Txt v="bodySm" color={colors.white} center>
              “Join now” opens 15 minutes before the start.
            </Txt>
          )}
          {!started && p.canRsvp && <LinkText label="Can't go" icon={null} onPress={() => setCantGoSheet(true)} />}
        </View>
      );
  } else if (checkedIn && trail && !p.canCheckOut) {
    bar = (
      <Banner
        tone="warning"
        title="You didn’t check out at the finish"
        body="Ask your leader to mark you as finished, so your points count."
      />
    );
  } else if (checkedIn && trail && finish) {
    const there = finish.distance != null && finish.distance <= finish.radius;
    bar = (
      <View style={{ gap: space(3) }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Txt v="bodySm" color={colors.primary}>
              {there ? 'YOU’RE AT THE FINISH' : 'HEAD TO THE FINISH'}
            </Txt>
            <Txt v="headingLg" color={colors.white}>
              {timer(att!.checkedInAt!, now)}
            </Txt>
          </View>
          <Button label="Check out" loading={busy} onPress={() => checkOut(false)} style={{ minWidth: 150 }} />
        </Row>
        <Txt v="bodySm" color={colors.white}>
          Check out at {finish.name}
          {finish.distance != null && !there ? ` (${distanceLabel(finish.distance - finish.radius)} away)` : ''}.
        </Txt>
        <LinkText
          label="Open the finish in Maps"
          icon={null}
          onPress={() =>
            Linking.openURL(
              Platform.OS === 'ios'
                ? `http://maps.apple.com/?daddr=${finish.lat},${finish.lng}`
                : `https://www.google.com/maps/dir/?api=1&destination=${finish.lat},${finish.lng}`,
            )
          }
        />
      </View>
    );
  } else if (checkedIn) {
    bar = (
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <Txt v="bodySm" color={colors.primary}>
            CHECKED IN
          </Txt>
          <Txt v="headingLg" color={colors.white}>
            {timer(att!.checkedInAt!, now)}
          </Txt>
        </View>
        <Button label="Check out" loading={busy} onPress={() => checkOut(false)} style={{ minWidth: 150 }} />
      </Row>
    );
  } else if (checkedOut || p.myStatus === 'ATTENDED' || p.myStatus === 'LEFT_EARLY') {
    const pts = p.myPoints;
    bar = (
      <View style={{ gap: space(3) }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Txt v="bodySm" color={pts?.status === 'ADDED' ? colors.primary : colors.warningLight}>
              {pts?.status === 'ADDED' ? 'POINTS ADDED' : 'POINTS PENDING'}
            </Txt>
            <Txt v="headingLg" color={colors.white}>
              +{num(pts?.points ?? att?.possiblePoints ?? 0)} points
            </Txt>
          </View>
          {p.myFeedback ? (
            <Button kind="outline" small label="Feedback sent" disabled />
          ) : (
            <Button small label="Add feedback" onPress={() => setFeedbackSheet(true)} disabled={!p.canGiveFeedback && ended} />
          )}
        </Row>
        {pts?.status !== 'ADDED' && (
          <Txt v="bodySm" color={colors.white}>
            Points are added once your leader’s report is reviewed.
          </Txt>
        )}
      </View>
    );
  } else if (p.myStatus === 'NO_SHOW' || (ended && going)) {
    bar = <Banner tone="warning" title="You missed this project" body="No points for this one. If you were there, ask your leader to fix your attendance." />;
  } else if (ended) {
    bar = <Txt v="bodyLgStrong" color={colors.white}>This project has ended</Txt>;
  } else if (p.canCheckIn && going) {
    bar = (
      <View style={{ gap: space(3) }}>
        {perm === 'denied' ? (
          <Banner tone="warning" title="Location is off" body="Turn on location so we can check you in at the project." />
        ) : checkInError ? (
          <Banner tone="error" title="Check-in failed" body={checkInError} />
        ) : (
          <Row gap={2}>
            <Icon name="navigation" size={18} color={inside ? colors.primary : colors.white} />
            <Txt v="bodyMd" color={colors.white} style={{ flex: 1 }}>
              {!here
                ? 'Finding your location…'
                : inside
                  ? `You’re inside the check-in zone${p.sites.length > 1 ? ` (${zone!.nearest!.name})` : ''}.`
                  : zone?.nearest
                    ? `You’re ${distanceLabel(zone.nearest.distance - zone.nearest.radius)} from the check-in zone.`
                    : 'This project has no check-in location.'}
            </Txt>
          </Row>
        )}
        <Row gap={3}>
          {perm === 'denied' ? (
            <Button
              label="Turn on"
              style={{ flex: 1 }}
              onPress={async () => {
                const r = await Location.requestForegroundPermissionsAsync();
                if (r.granted) setPerm('granted');
                else if (Platform.OS !== 'web') void Linking.openSettings();
              }}
            />
          ) : (
            <Button label={checkInError ? 'Try again' : 'Check in'} style={{ flex: 1 }} loading={busy} disabled={!inside && !checkInError} onPress={checkIn} />
          )}
          {!started && <Button kind="outline" label="Can't go" style={{ flex: 1 }} onPress={() => setCantGoSheet(true)} />}
        </Row>
      </View>
    );
  } else if (p.canCheckIn && !going) {
    bar = (
      <DateAndAction p={p}>
        <Button label="I'm going" disabled={!p.canRsvp} onPress={() => setGoingSheet(true)} style={{ minWidth: 150 }} />
      </DateAndAction>
    );
  } else if (going) {
    bar = (
      <DateAndAction p={p} going>
        <Button kind="outline" label="Can't go" onPress={() => setCantGoSheet(true)} style={{ minWidth: 130 }} />
      </DateAndAction>
    );
  } else {
    bar = (
      <DateAndAction p={p}>
        <Button
          label={p.canRsvp ? "I'm going" : p.rsvpClosed ? 'RSVP closed' : 'RSVP closed'}
          disabled={!p.canRsvp}
          onPress={() => setGoingSheet(true)}
          style={{ minWidth: 150 }}
        />
      </DateAndAction>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView contentContainerStyle={{ paddingBottom: space(8) }}>
        <View>
          <ProjectCover uri={p.coverUrl} height={260} rounded={false} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
            style={[s.floatBtn, { top: insets.top + space(3) }]}
          >
            <Icon name="arrow-left" size={22} />
          </Pressable>
        </View>
        <View style={{ padding: space(4), gap: space(3) }}>
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            {p.causes.slice(0, 2).map((c) => (
              <Tag key={c} label={c} tone="brand" />
            ))}
            {cancelled ? <Tag label="Cancelled" tone="muted" /> : p.status === 'LIVE' ? <Tag label="Live" tone="brand" /> : null}
            {online ? <Tag label="Online" tone="info" /> : null}
            {p.isNational ? <Tag label="National" tone="accent" /> : null}
          </Row>
          <H v="headingLg">{p.title}</H>
          {p.isNational ? (
            <Row gap={3}>
              <Image source={require('../../../assets/images/logo-dark.png')} style={{ width: 65, height: 34 }} contentFit="contain" />
              <Txt v="bodySm" color={colors.mutedForeground} style={{ flex: 1 }}>
                Organised by {organiserName(p)}
              </Txt>
            </Row>
          ) : (
            <Txt v="bodySm" color={colors.mutedForeground}>
              Hosted by {organiserName(p)}
            </Txt>
          )}

          {cancelled && (
            <Banner
              tone="error"
              title={`Cancelled by the leader${CANCEL_REASONS[p.cancelReason ?? ''] ? ` · ${CANCEL_REASONS[p.cancelReason ?? '']}` : ''}`}
              body={p.cancelNote ? `Leader’s note: “${p.cancelNote}”` : null}
            />
          )}
          {p.rsvpClosed && !cancelled && !ended && !going && <Banner tone="warning" title="RSVP is closed" body="The leader closed RSVP for this project." />}

          <View style={{ gap: space(2), marginTop: space(1) }}>
            <Row gap={5} style={{ flexWrap: 'wrap', rowGap: space(2) }}>
              {online ? <Meta icon="video" label="Online" /> : p.locationName ? <Meta icon="map-pin" label={p.locationName} /> : null}
              <Meta icon="users" label={`${p.goingCount} going`} />
            </Row>
            <Row gap={5} style={{ flexWrap: 'wrap', rowGap: space(2) }}>
              <Meta icon="calendar" label={dayDate(p.startAt)} />
              <Meta icon="clock" label={time(p.startAt)} />
              <Meta icon="watch" label={duration(p.durationMinutes)} />
            </Row>
          </View>

          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), marginTop: space(2) }}>
            <Txt v="displayMd" color={colors.contrast}>
              {num(online ? 0 : fullPoints)}
            </Txt>
            <View style={{ flex: 1 }}>
              <Row gap={1}>
                <Icon name="star" size={16} />
                <Txt v="labelCard" color={colors.contrast}>
                  POINTS
                </Txt>
              </Row>
              <Txt v="bodySm" style={{ marginTop: 4 }}>
                {online
                  ? 'Online projects give points to the organising team only'
                  : minuteMarks
                    ? 'For the full duration (1 per minute)'
                    : p.fixedPoints ? `Set by the ${p.isNational ? 'national team' : 'District Director'}` : 'For the full duration (10 per hour)'}
              </Txt>
            </View>
          </Card>

          {p.description ? <Txt v="bodyMd">{p.description}</Txt> : null}

          {(p.familyFriendly || p.transportProvided || p.skillsNeeded.length > 0) && (
            <Row gap={2} style={{ flexWrap: 'wrap' }}>
              {p.familyFriendly && <Tag label="Family friendly" tone="success" />}
              {p.transportProvided && <Tag label="Transport provided" tone="info" />}
              {p.skillsNeeded.map((sk) => (
                <Tag key={sk} label={sk} tone="outline" />
              ))}
            </Row>
          )}

          {!online && zone && zone.sites.length > 0 && (
            <>
              <SectionLabel>Check-in zone</SectionLabel>
              {zone.sites.map((site) => (
                <Card key={site.id} tone="page" onPress={() => openMap(site.latitude, site.longitude, site.name)}>
                  <Row gap={3}>
                    <View style={s.zoneDot}>
                      <Icon name="map-pin" size={20} color={colors.brandAccent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Txt v="bodyLgStrong" color={colors.contrast} lines={2}>
                        {site.name}
                      </Txt>
                      <Txt v="bodySm" color={colors.mutedForeground}>
                        Check in within {site.checkInRadiusM} m
                      </Txt>
                    </View>
                    <Txt v="bodyMdStrong" color={colors.link}>
                      Open map
                    </Txt>
                  </Row>
                </Card>
              ))}
            </>
          )}

          {p.committee.length > 0 && (
            <>
              <SectionLabel>Organising team</SectionLabel>
              {p.committee.map((m) => (
                <Row key={m.id} gap={3} style={{ paddingVertical: space(2) }}>
                  <Avatar uri={m.photoUrl} verified={m.verified} name={m.name} size={40} />
                  <View style={{ flex: 1 }}>
                    <Txt v="bodyLgStrong" color={colors.contrast}>
                      {m.name}
                    </Txt>
                    <Txt v="bodySm" color={colors.mutedForeground}>
                      {m.title}
                    </Txt>
                  </View>
                  {m.contactPhone ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={`Call ${m.name}`} onPress={() => Linking.openURL(`tel:${m.contactPhone}`)} hitSlop={8}>
                      <Icon name="phone" size={20} />
                    </Pressable>
                  ) : null}
                </Row>
              ))}
            </>
          )}

          {p.partners.length > 0 && (
            <>
              <SectionLabel>Partners</SectionLabel>
              {p.partners.map((pa) => (
                <Row key={pa.id} gap={3} style={{ paddingVertical: space(2) }}>
                  <Avatar uri={pa.logoUrl} name={pa.name} size={40} />
                  <View style={{ flex: 1 }}>
                    <Txt v="bodyLgStrong" color={colors.contrast}>
                      {pa.name}
                    </Txt>
                    {pa.contribution ? (
                      <Txt v="bodySm" color={colors.mutedForeground}>
                        {pa.contribution}
                      </Txt>
                    ) : null}
                  </View>
                </Row>
              ))}
            </>
          )}

          {!cancelled && !ended && going && (
            <View style={{ marginTop: space(4) }}>
              <LinkText label="Add to Google Calendar" icon="calendar" onPress={() => Linking.openURL(p.calendar.googleUrl)} />
            </View>
          )}
        </View>
      </ScrollView>

      <BottomBar dark>{bar}</BottomBar>

      <GoingSheet
        visible={goingSheet}
        p={p}
        onClose={() => setGoingSheet(false)}
        onDone={async () => {
          setGoingSheet(false);
          toast("You're going! We'll remind you before it starts.");
          await reload();
        }}
      />
      <CantGoSheet
        visible={cantGoSheet}
        id={p.id}
        onClose={() => setCantGoSheet(false)}
        onDone={async () => {
          setCantGoSheet(false);
          toast('Thanks for letting the leader know');
          await reload();
        }}
      />
      <Sheet visible={earlySheet} onClose={() => setEarlySheet(false)} title="Check out early?">
        <Txt v="bodyLg">
          The project ends at {time(p.endAt)}. Your time active stops when you check out.
        </Txt>
        <Row gap={3} style={{ marginTop: space(6) }}>
          <Button kind="outline" label="Stay" style={{ flex: 1 }} onPress={() => setEarlySheet(false)} />
          <Button label="Check out" style={{ flex: 1 }} loading={busy} onPress={() => checkOut(true)} />
        </Row>
      </Sheet>
      <Popup
        visible={checkedOutPopup}
        onClose={() => setCheckedOutPopup(false)}
        icon="check-circle"
        title="You’re checked out. Thank you!"
        body={`You could earn ${num(p.myPoints?.points ?? att?.possiblePoints ?? 0)} points. They’re added once your leader’s report is reviewed.`}
      >
        <Button
          label="Add feedback"
          onPress={() => {
            setCheckedOutPopup(false);
            setFeedbackSheet(true);
          }}
        />
        <Button kind="ghost" label="Later" onPress={() => setCheckedOutPopup(false)} />
      </Popup>
      <FeedbackSheet
        visible={feedbackSheet}
        id={p.id}
        onClose={() => setFeedbackSheet(false)}
        onDone={async () => {
          setFeedbackSheet(false);
          toast('Feedback sent. Thank you!');
          await reload();
        }}
      />
    </View>
  );
}

function openMap(lat: number, lng: number, label: string) {
  const q = encodeURIComponent(label);
  const url = Platform.select({
    ios: `maps:0,0?q=${q}&ll=${lat},${lng}`,
    android: `geo:${lat},${lng}?q=${lat},${lng}(${q})`,
    default: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
  });
  void Linking.openURL(url);
}

function DateAndAction({ p, going, children }: { p: ProjectDetails; going?: boolean; children: React.ReactNode }) {
  return (
    <Row gap={3} style={{ justifyContent: 'space-between' }}>
      <View style={{ flex: 1 }}>
        {going ? (
          <Row gap={1}>
            <Icon name="check-circle" size={16} color={colors.primary} />
            <Txt v="bodySmStrong" color={colors.primary}>
              YOU’RE GOING
            </Txt>
          </Row>
        ) : null}
        <Row gap={2} style={{ alignItems: 'flex-end', flexWrap: 'wrap', rowGap: 0 }}>
          <Txt v="headingMd" color={colors.white}>
            {dayDate(p.startAt)}
          </Txt>
          <Txt v="bodySm" color={colors.white} style={{ marginBottom: 2 }}>
            {time(p.startAt)}
          </Txt>
        </Row>
      </View>
      {children}
    </Row>
  );
}

function GoingSheet({ visible, p, onClose, onDone }: { visible: boolean; p: ProjectDetails; onClose: () => void; onDone: () => void }) {
  const [answers, setAnswers] = useState<Record<string, string | number | boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const missing = p.rsvpQuestions.some((q) => q.required && (answers[q.key] === undefined || answers[q.key] === '' || answers[q.key] === false));
  async function send() {
    setBusy(true);
    setError(null);
    try {
      await api(`/projects/${p.id}/rsvp`, {
        method: 'PUT',
        body: {
          status: 'GOING',
          answers: {
            transport: answers.transport,
            guests: answers.guests ? Number(answers.guests) : 0,
            agreeGuidelines: answers.agreeGuidelines === true,
            custom: answers.custom,
          },
        },
      });
      setAnswers({});
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet visible={visible} onClose={onClose} title="Before you go">
      {p.rsvpQuestions.map((q) => (
        <View key={q.key} style={{ marginBottom: space(5) }}>
          {q.type === 'CONFIRM' ? (
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: answers[q.key] === true }} onPress={() => setAnswers({ ...answers, [q.key]: !(answers[q.key] === true) })}>
              <Row gap={3} center={false}>
                <View style={[s.check, answers[q.key] === true && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
                  {answers[q.key] === true ? <Icon name="check" size={16} /> : null}
                </View>
                <Txt v="bodyMd" color={colors.contrast} style={{ flex: 1 }}>
                  {q.question}
                </Txt>
              </Row>
            </Pressable>
          ) : q.type === 'CHOICE' ? (
            <>
              <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginBottom: space(2) }}>
                {q.question}
              </Txt>
              <Row gap={2} style={{ flexWrap: 'wrap' }}>
                {q.options?.map((o) => (
                  <Chip key={o.value} label={o.label} selected={answers[q.key] === o.value} onPress={() => setAnswers({ ...answers, [q.key]: o.value })} />
                ))}
              </Row>
              {q.note ? (
                <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: space(2) }}>
                  {q.note}
                </Txt>
              ) : null}
            </>
          ) : q.type === 'NUMBER' ? (
            <>
              <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginBottom: space(2) }}>
                {q.question}
              </Txt>
              <Row gap={2}>
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <Chip key={n} label={String(n)} selected={(answers[q.key] ?? 0) === n} onPress={() => setAnswers({ ...answers, [q.key]: n })} />
                ))}
              </Row>
            </>
          ) : (
            <Field label={q.question} value={String(answers[q.key] ?? '')} onChangeText={(t) => setAnswers({ ...answers, [q.key]: t })} multiline />
          )}
        </View>
      ))}
      {error ? <Banner tone="error" title={error} /> : null}
      <Button label="I'm going" disabled={missing} loading={busy} onPress={send} style={{ marginTop: space(2) }} />
    </Sheet>
  );
}

function CantGoSheet({ visible, id, onClose, onDone }: { visible: boolean; id: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet visible={visible} onClose={onClose} title="Can’t go?">
      <Txt v="bodyMd" style={{ marginBottom: space(4) }}>
        We’ll remove you from the list. You can mark “I’m going” again until RSVP closes.
      </Txt>
      <Field label="Reason" optional value={reason} onChangeText={setReason} multiline placeholder="Let the leader know why" hint="Only your club’s leaders see this." />
      {error ? <Banner tone="error" title={error} /> : null}
      <Row gap={3} style={{ marginTop: space(2) }}>
        <Button kind="outline" label="Keep my spot" style={{ flex: 1 }} onPress={onClose} />
        <Button
          label="Yes, I can’t go"
          style={{ flex: 1 }}
          loading={busy}
          onPress={async () => {
            setBusy(true);
            setError(null);
            try {
              await api(`/projects/${id}/rsvp`, { method: 'PUT', body: { status: 'CANT_GO', cantGoReason: reason.trim() } });
              setReason('');
              onDone();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        />
      </Row>
    </Sheet>
  );
}

function Stars({ value, onChange, size = 32 }: { value: number; onChange: (n: number) => void; size?: number }) {
  return (
    <Row gap={2}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable key={n} accessibilityRole="button" accessibilityLabel={`${n} stars`} onPress={() => onChange(n)} hitSlop={4}>
          <Icon name="star" size={size} color={n <= value ? colors.warning : colors.border} />
        </Pressable>
      ))}
    </Row>
  );
}

function FeedbackSheet({ visible, id, onClose, onDone }: { visible: boolean; id: string; onClose: () => void; onDone: () => void }) {
  const [rating, setRating] = useState(0);
  const [organisation, setOrganisation] = useState(0);
  const [safety, setSafety] = useState(0);
  const [leadership, setLeadership] = useState(0);
  const [again, setAgain] = useState<'YES' | 'MAYBE' | 'NO' | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = rating && organisation && safety && leadership && again;
  return (
    <Sheet visible={visible} onClose={onClose} title="How was it?">
      <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginBottom: space(2) }}>
        Overall
      </Txt>
      <Stars value={rating} onChange={setRating} size={36} />
      {(
        [
          ['Organisation', organisation, setOrganisation],
          ['Safety', safety, setSafety],
          ['Leadership', leadership, setLeadership],
        ] as [string, number, (n: number) => void][]
      ).map(([label, v, set]) => (
        <Row key={label} style={{ justifyContent: 'space-between', marginTop: space(4) }}>
          <Txt v="bodyMd" color={colors.contrast}>
            {label}
          </Txt>
          <Stars value={v} onChange={set} size={24} />
        </Row>
      ))}
      <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginTop: space(5), marginBottom: space(2) }}>
        Would you volunteer with us again?
      </Txt>
      <Row gap={2}>
        <Chip label="Yes" selected={again === 'YES'} onPress={() => setAgain('YES')} />
        <Chip label="Maybe" selected={again === 'MAYBE'} onPress={() => setAgain('MAYBE')} />
        <Chip label="No" selected={again === 'NO'} onPress={() => setAgain('NO')} />
      </Row>
      <View style={{ marginTop: space(5) }}>
        <Field label="Comment" optional value={comment} onChangeText={setComment} multiline placeholder="What went well? What could be better?" />
      </View>
      {error ? <Banner tone="error" title={error} /> : null}
      <Button
        label="Send feedback"
        disabled={!ready}
        loading={busy}
        onPress={async () => {
          setBusy(true);
          setError(null);
          try {
            await api(`/projects/${id}/feedback`, { method: 'POST', body: { rating, organisation, safety, leadership, volunteerAgain: again, comment: comment.trim() } });
            onDone();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      />
    </Sheet>
  );
}

const s = StyleSheet.create({
  floatBtn: { position: 'absolute', left: space(4), width: 44, height: 44, borderRadius: radius.md, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  zoneDot: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  check: { width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: colors.contrast, alignItems: 'center', justifyContent: 'center' },
});
