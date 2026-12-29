import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, Share, View } from 'react-native';
import { openPrivacy, openTerms } from '@/components/LegalLinks';
import { universityName } from '@/components/InterestUniversityField';
import { PhotoChoice } from '@/components/PhotoChoice';
import { ShareCards } from '@/components/ShareCards';
import { type ShareClose, ShareLevelPopup } from '@/components/ShareLevelPopup';
import { TitleCard } from '@/components/TitleCard';
import { Avatar, Banner, Button, Card, Field, H, Icon, ListRow, Popup, Row, Screen, SectionLabel, Sheet, Tag, Txt, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { CLUB_TYPE, canFollowUniversity, clubLine, withoutClub } from '@/lib/club';
import { openPdf } from '@/lib/download';
import { num, shortDate } from '@/lib/format';
import { goHome, useSession } from '@/lib/session';
import { markShareSeen } from '@/lib/share';
import { colors, space } from '@/lib/theme';
import type { Points, Positions, ShareInfo, StudentVerification, Verification } from '@/lib/types';
import { useApi } from '@/lib/useApi';

type PublicLink = { code: string; url: string; shareText: string };
type Invite = { code: string; shareText: string; gemsPerFriend: number; gemsEarned: number; friends: unknown[] };

const TYPE_LABEL: Record<string, string> = {
  SCHOOL_STUDENT: 'School student',
  UNIVERSITY_STUDENT: 'University student',
  PROFESSIONAL: 'Professional',
  CORPORATE: 'Corporate employee',
  OTHER: 'Volunteer',
};

// Profile tab (Journey 9): profile, club, certificate, invite, log out and delete.
export default function Profile() {
  const { me, club, reload, signOut, forget } = useSession();
  const toast = useToast();
  const points = useApi<Points>('/users/me/points');
  const positions = useApi<Positions>('/users/me/positions');
  const invite = useApi<Invite>('/users/me/invite');
  const publicLink = useApi<PublicLink>('/users/me/public-profile');
  const share = useApi<ShareInfo>('/users/me/share');
  const verified = useApi<Verification>('/users/me/verification');
  const verify = useApi<StudentVerification>('/clubs/me/student-verification');
  const [photo, setPhoto] = useState<'share' | 'change' | null>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [logout, setLogout] = useState(false);
  const [del, setDel] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const suspended = club?.state === 'SUSPENDED';
  const profile = me?.profile;
  // Titles held now are on the title card; the list below keeps the paused ones.
  const titles = positions.data?.current.filter((p) => p.status === 'ACTIVE');
  const paused = positions.data?.current.filter((p) => p.status !== 'ACTIVE') ?? [];
  // A verified student profile also makes a Volunteer verified, so the banner says so.
  const studentHint =
    club?.current?.clubType !== 'UNIVERSITY' || !verify.data?.required
      ? ''
      : verify.data.status === 'WAITING'
        ? ' You’re also verified as soon as your leaders approve your student ID.'
        : ' Or verify your student profile below.';
  // Without a photo: the picture to share with an empty place. With one: a small choice.
  const openPhoto = () => setPhoto(share.data?.addPhoto ? 'share' : 'change');
  const photoSaved = () => {
    setPhoto(null);
    toast('Your photo is saved');
  };
  const closeShare = (how: ShareClose) => {
    if (how === 'saved') return photoSaved();
    setPhoto(null);
    // Still without a photo: the pop-up stays for when there is one.
    if (share.data?.addPhoto || !share.data?.popup) return;
    markShareSeen(share.data.popup.level);
    if (how === 'share') router.push({ pathname: '/share', params: { card: 'level' } });
  };
  const cancelRequest = async () => {
    await api('/clubs/me/request', { method: 'DELETE' }).catch((e: Error) => toast(e.message, 'error'));
    await reload();
  };

  return (
    <Screen onRefresh={() => void reload()}>
      <View style={{ alignItems: 'center', paddingTop: space(6) }}>
        <Pressable accessibilityRole="button" accessibilityLabel={profile?.imageUrl ? 'Change your photo' : 'Add a photo'} onPress={openPhoto} style={({ pressed }) => pressed && { opacity: 0.8 }}>
          <Avatar uri={profile?.imageUrl} verified={me?.verified} name={profile?.name} size={96} />
          {/* The verified tick has the right corner. */}
          <View style={{ position: 'absolute', bottom: 0, ...(me?.verified ? { left: 0 } : { right: 0 }), backgroundColor: colors.primary, borderRadius: 16, padding: 6 }}>
            <Icon name="camera" size={16} />
          </View>
        </Pressable>
        <H v="headingLg" style={{ marginTop: space(3), textAlign: 'center' }}>
          {profile?.name ?? 'Volunteer'}
        </H>
        <Row gap={2} style={{ marginTop: space(2), flexWrap: 'wrap', justifyContent: 'center' }}>
          <Tag label={suspended ? 'Suspended' : 'Active'} tone={suspended ? 'error' : 'success'} />
          {points.data ? <Tag label={points.data.level.name} tone="navy" /> : null}
          {profile?.volunteerType ? <Tag label={TYPE_LABEL[profile.volunteerType]} tone="outline" /> : null}
          {verified.data ? <Tag label={verified.data.verified ? 'Verified' : 'Unverified'} tone={verified.data.verified ? 'brand' : 'amber'} /> : null}
        </Row>
        <TitleCard titles={titles} />
        {points.data?.volunteerNumber ? (
          <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: space(2) }}>
            Volunteer number {points.data.volunteerNumber}
          </Txt>
        ) : null}
        {points.data?.volunteerSince ? (
          <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: space(2) }}>
            Volunteer since {shortDate(points.data.volunteerSince)}
          </Txt>
        ) : null}
        <Row gap={2} style={{ marginTop: space(4), flexWrap: 'wrap', justifyContent: 'center' }}>
          <Button kind="outline" small label="Edit profile" icon={<Icon name="edit-2" size={16} />} onPress={() => router.push('/profile-edit')} />
          <Button
            small
            label="Share my profile"
            icon={<Icon name="share-2" size={16} />}
            disabled={!publicLink.data}
            onPress={() => publicLink.data && Share.share({ message: publicLink.data.shareText })}
          />
        </Row>
        {publicLink.data && (
          <Button kind="ghost" small label="See my public profile" onPress={() => void Linking.openURL(publicLink.data!.url)} />
        )}
      </View>

      {suspended && (
        <View style={{ marginTop: space(4) }}>
          <Banner tone="error" title="Your account is suspended" body="Your club’s leaders paused your account. You can look around, but project and gem actions are off. Contact your leaders." />
        </View>
      )}

      {verified.data && !verified.data.verified ? (
        <View style={{ marginTop: space(4) }}>
          <Banner
            tone="warning"
            title="You’re not verified yet"
            body={`Check in at ${verified.data.checkInsNeeded} projects to become a verified Volunteer. You’ve checked in at ${verified.data.checkIns} so far.${studentHint}`}
          />
        </View>
      ) : null}

      {share.data ? <ShareCards share={share.data} onAddPhoto={openPhoto} /> : null}

      <SectionLabel>Club</SectionLabel>
      <Card tone="white">
        <Row gap={3}>
          <Icon name={club?.current ? CLUB_TYPE[club.current.clubType].icon : club?.schoolRequest ? 'clock' : 'user'} size={22} />
          <View style={{ flex: 1 }}>
            <Txt v="bodyLgStrong" color={colors.contrast}>
              {clubLine(club) || '—'}
            </Txt>
            <Txt v="bodySm" color={colors.mutedForeground}>
              {club?.current ? CLUB_TYPE[club.current.clubType].label : club?.schoolRequest ? 'Waiting for its club. You can join any project meanwhile.' : 'No club. You can join any project.'}
            </Txt>
          </View>
        </Row>
        {suspended ? null : (
          <Button kind="outline" small label={club?.current ? 'Change club' : 'Join a club'} style={{ marginTop: space(3), alignSelf: 'flex-start' }} onPress={() => router.push('/change-club')} />
        )}
      </Card>
      {club?.current && club.schoolRequest ? (
        <View style={{ marginTop: space(3) }}>
          <Banner tone="info" title={`Waiting for ${club.schoolRequest.name}`} body="You move to your school’s club when it opens." />
          <Button kind="ghost" small label="Stay in my club" onPress={cancelRequest} />
        </View>
      ) : null}
      {profile && canFollowUniversity(me, club) ? (
        <ListRow
          icon="book-open"
          title={profile.interestClub ? universityName(profile.interestClub) : 'Interest university'}
          subtitle={profile.interestClub ? 'Interest university. You see its projects too.' : 'Choose a university to see its projects too'}
          onPress={() => router.push('/profile-edit')}
        />
      ) : null}
      {club?.current?.clubType === 'UNIVERSITY' && verify.data && verify.data.status !== 'NOT_NEEDED' ? (
        <ListRow
          icon={verify.data.status === 'VERIFIED' ? 'check-circle' : 'shield'}
          title="Student profile"
          subtitle={
            verify.data.status === 'VERIFIED'
              ? 'Verified student'
              : verify.data.status === 'WAITING'
                ? 'Student ID sent, waiting for your leaders'
                : 'Verify that you’re a student, for your certificate and letters'
          }
          onPress={() => router.push('/verify-student')}
          right={verify.data.status === 'VERIFIED' ? <Tag label="Verified" tone="brand" /> : undefined}
        />
      ) : null}
      {club?.pendingRequest && (
        <View style={{ marginTop: space(3) }}>
          <Banner tone="warning" title={`Waiting for ${club.pendingRequest.clubName}`} body="Your request to switch is with that club’s leaders." />
          <Button
            kind="ghost"
            small
            label="Cancel request"
            onPress={cancelRequest}
          />
        </View>
      )}

      {paused.length > 0 && (
        <>
          <SectionLabel>Positions</SectionLabel>
          {paused.map((p) => (
            <ListRow key={p.id} icon="award" title={p.title} subtitle={`${p.clubName} · ${p.term} · ${p.status.toLowerCase()}`} />
          ))}
        </>
      )}

      <SectionLabel>Your volunteering</SectionLabel>
      <ListRow icon="star" title="My Volunteer Marks" subtitle={points.data ? `${num(points.data.points)} marks · ${num(points.data.hours)} hours` : undefined} onPress={() => router.push('/points')} />
      {points.data?.oldApp?.linked && points.data.oldApp.projects ? (
        <ListRow
          icon="clock"
          title="Old app history"
          subtitle={`${num(points.data.oldApp.points)} points · ${num(points.data.oldApp.projects)} ${points.data.oldApp.projects === 1 ? 'project' : 'projects'}`}
          onPress={() => router.push('/points?tab=history')}
        />
      ) : points.data?.oldApp && !points.data.oldApp.linked && points.data.oldApp.canAsk ? (
        <ListRow icon="search" title="Find my old app history" subtitle="Used our previous app? Get your marks and projects here" onPress={() => router.push('/old-history')} />
      ) : null}
      <ListRow
        icon="download"
        title="Certificate"
        subtitle={
          points.data?.certificate.unlocked
            ? points.data.certificate.needsStudentVerification
              ? 'Verify your student profile to download it'
              : 'Download your certificate'
            : `Unlocks at ${num(points.data?.certificate.points ?? 500)} points`
        }
        onPress={
          points.data?.certificate.unlocked
            ? points.data.certificate.needsStudentVerification
              ? () => router.push('/verify-student')
              : () => openPdf('/users/me/certificate', 'Zero-Plastic-certificate.pdf').catch((e: Error) => toast(e.message, 'error'))
            : undefined
        }
        right={points.data?.certificate.unlocked ? undefined : <Icon name="lock" size={18} color={colors.mutedForeground} />}
      />
      <ListRow icon="gift" title="Rewards" subtitle="Spend your gems" onPress={() => router.push('/rewards')} />
      <ListRow icon="bar-chart-2" title="Leaderboards" subtitle="Top Volunteers across the movement" onPress={() => router.push('/leaderboards')} />
      {withoutClub(club) ? null : <ListRow icon="award" title="Volunteer of the Month" subtitle="Nominate someone and see the winners" onPress={() => router.push('/month')} />}
      <ListRow icon="file-text" title="Recommendation letters" subtitle="Ask for a signed letter" onPress={() => router.push('/letters')} />
      <ListRow icon="users" title="Feed settings" subtitle="Choose if Volunteers you’ve met can see you" onPress={() => router.push('/feed-settings')} />
      <ListRow icon="bell" title="Notification settings" onPress={() => router.push('/notification-settings')} />

      {invite.data && (
        <>
          <SectionLabel>Invite a friend</SectionLabel>
          <Card>
            <Txt>
              Get {invite.data.gemsPerFriend} gems when a friend you invite finishes their first project.
            </Txt>
            <Row style={{ marginTop: space(3), justifyContent: 'space-between' }}>
              <View>
                <Txt v="bodySm" color={colors.mutedForeground}>
                  Your code
                </Txt>
                <Txt v="headingMd" color={colors.contrast} style={{ letterSpacing: 2 }}>
                  {invite.data.code}
                </Txt>
              </View>
              <Button small label="Share" icon={<Icon name="share-2" size={16} />} onPress={() => Share.share({ message: invite.data!.shareText })} />
            </Row>
            {invite.data.friends.length > 0 && (
              <Txt v="bodySm" style={{ marginTop: space(3) }}>
                {invite.data.friends.length} friends joined · {invite.data.gemsEarned} gems earned
              </Txt>
            )}
          </Card>
          <ListRow icon="user-plus" title="Have a friend’s invite code?" subtitle="Add it in your first 14 days so they get their gems" onPress={() => setCodeOpen(true)} />
        </>
      )}
      <InviteCodeSheet visible={codeOpen} onClose={() => setCodeOpen(false)} />

      <SectionLabel>Talk to us</SectionLabel>
      <ListRow icon="send" title="Tell the Founder" subtitle="A complaint or a suggestion, straight to the Founder" onPress={() => router.push('/founder')} />

      <SectionLabel>Account</SectionLabel>
      <ListRow icon="mail" title={me?.email ?? '—'} subtitle="Sign-in email" />
      <ListRow icon="file-text" title="Terms of use" onPress={openTerms} />
      <ListRow icon="shield" title="Privacy policy" onPress={openPrivacy} />
      <ListRow icon="log-out" title="Log out" onPress={() => setLogout(true)} />
      <ListRow icon="trash-2" title="Delete my account" danger onPress={() => setDel(true)} />
      <Txt v="bodyXs" color={colors.mutedForeground} center style={{ marginTop: space(6) }}>
        ZeroPlastic One · version {Constants.expoConfig?.version}
      </Txt>

      {photo === 'share' && share.data ? <ShareLevelPopup share={share.data} onShare={(s) => share.setData(() => s)} onClose={closeShare} /> : null}
      <Popup visible={photo === 'change'} onClose={() => (savingPhoto ? undefined : setPhoto(null))} title={profile?.imageUrl ? 'Change your photo' : 'Add your photo'}>
        <PhotoChoice
          busy={savingPhoto}
          onBusy={setSavingPhoto}
          onSaved={async () => {
            await share.reload();
            photoSaved();
          }}
        />
        <Button kind="ghost" label="Cancel" disabled={savingPhoto} onPress={() => setPhoto(null)} />
      </Popup>
      <Popup visible={logout} onClose={() => setLogout(false)} icon="log-out" iconTone="info" title="Log out?" body="You can sign in again any time with the same email.">
        <Button label="Log out" onPress={() => void signOut()} />
        <Button kind="ghost" label="Cancel" onPress={() => setLogout(false)} />
      </Popup>
      <Popup
        visible={del}
        onClose={() => setDel(false)}
        icon="alert-triangle"
        iconTone="error"
        title="Delete your account?"
        body="This is permanent. Your profile, photo and sign-in are deleted and you leave your club. Points can’t be moved to a new account."
      >
        <Button
          kind="danger"
          label="Delete my account"
          loading={busy}
          onPress={async () => {
            setBusy(true);
            try {
              await api('/users/me', { method: 'DELETE' });
              setDel(false);
              await forget();
            } catch (e) {
              toast((e as Error).message, 'error');
              await goHome(reload);
            } finally {
              setBusy(false);
            }
          }}
        />
        <Button kind="ghost" label="Keep my account" onPress={() => setDel(false)} />
      </Popup>
    </Screen>
  );
}

function InviteCodeSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const toast = useToast();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ invitedBy: string | null }>('/users/me/invite-code', { method: 'POST', body: { code: code.trim().toUpperCase() } });
      toast(res.invitedBy ? `Thanks! ${res.invitedBy} invited you` : 'Invite code added');
      setCode('');
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet visible={visible} onClose={onClose} title="Friend’s invite code">
      <Field label="Invite code" value={code} onChangeText={(t) => setCode(t.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())} autoCapitalize="characters" autoCorrect={false} maxLength={12} placeholder="e.g. 4KPFN9FD" />
      {error ? <Banner tone="error" title={error} /> : null}
      <Button label="Add code" disabled={code.trim().length < 6} loading={busy} onPress={save} />
    </Sheet>
  );
}
