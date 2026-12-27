import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { DateField } from '@/components/DateField';
import { InterestUniversityField } from '@/components/InterestUniversityField';
import { PhoneField } from '@/components/PhoneField';
import { Avatar, Banner, BottomBar, Button, Field, Gap, Icon, Popup, Screen, SelectCard, TopBar, Txt } from '@/components/ui';
import { api, uploadPhoto } from '@/lib/api';
import { fullNumber, phoneEntry, phoneError } from '@/lib/phone';
import { pickPhotos } from '@/lib/photos';
import { goHome, homeFor, useSession } from '@/lib/session';
import { LOCATION_ASKED, secure } from '@/lib/storage';
import { colors, space } from '@/lib/theme';
import type { InterestClub, VolunteerType } from '@/lib/types';

const TYPES: { value: VolunteerType; title: string; subtitle: string; icon: 'edit-3' | 'book-open' | 'briefcase' | 'home' | 'user' }[] = [
  { value: 'SCHOOL_STUDENT', title: 'School student', subtitle: 'You can join your school’s club', icon: 'edit-3' },
  { value: 'UNIVERSITY_STUDENT', title: 'University student', subtitle: 'You can join your university’s club', icon: 'book-open' },
  { value: 'PROFESSIONAL', title: 'Professional', subtitle: 'You can join your district club or be independent', icon: 'briefcase' },
  { value: 'CORPORATE', title: 'Corporate employee', subtitle: 'You can join your district club or be independent', icon: 'home' },
  { value: 'OTHER', title: 'Other', subtitle: 'You can join your district club or be independent', icon: 'user' },
];

/** Under 13, by the calendar. The screen gives no hint about it before a birthday is entered (Google's rule for age questions). */
function tooYoung(birthday: string) {
  const [y, m, d] = birthday.split('-').map(Number);
  return new Date(y + 13, m - 1, d) > new Date();
}

// Onboarding 5: Your details. The name locks after sign-up because it prints on the certificate.
// Until a club is picked, the Volunteer can come back here from the next step and change anything.
export default function Details() {
  const { me, reload, signOut } = useSession();
  const [name, setName] = useState(me?.profile?.name ?? '');
  const [phone, setPhone] = useState(() => phoneEntry(me?.phone));
  const [birthday, setBirthday] = useState<string | null>(me?.profile?.birthday?.slice(0, 10) ?? null);
  const [type, setType] = useState<VolunteerType | null>(me?.profile?.volunteerType ?? null);
  const [company, setCompany] = useState(me?.profile?.companyName ?? '');
  const [interest, setInterest] = useState<InterestClub | null>(me?.profile?.interestClub ?? null);
  const [invite, setInvite] = useState('');
  const [photo, setPhoto] = useState<{ uri: string; mimeType: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const canFollow = !!type && type !== 'UNIVERSITY_STUDENT' && type !== 'SCHOOL_STUDENT';
  const answers = {
    name: name.trim(),
    phone: fullNumber(phone),
    birthday,
    volunteerType: type,
    companyName: type === 'CORPORATE' ? company.trim() : undefined,
    interestClubId: canFollow && interest ? interest.id : undefined,
    inviteCode: invite.trim() || undefined,
  };
  const now = JSON.stringify(answers);
  // What the server already has, so coming back and going on without a change saves nothing again.
  const [saved, setSaved] = useState({ answers: me?.detailsCompleted ? now : null, photo: null as string | null });

  /** A corrected answer loses its red message straight away, not at the next Continue. */
  const edit =
    <T,>(field: string, set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setErrors((e) => (e[field] ? { ...e, [field]: '' } : e));
    };

  async function save() {
    const e: Record<string, string> = {};
    if (name.trim().length < 2) e.name = 'Enter your full name';
    if (!answers.phone) e.phone = phoneError(phone);
    if (!birthday) e.birthday = 'Enter your birthday as day, month and year';
    else if (new Date(birthday) > new Date()) e.birthday = 'Your birthday must be in the past';
    else if (tooYoung(birthday) && birthday !== me?.profile?.birthday?.slice(0, 10)) e.birthday = 'ZeroPlastic One is for people aged 13 and over. We’d love to see you when you’re 13!';
    if (!type) e.type = 'Pick what describes you';
    if (type === 'CORPORATE' && company.trim().length < 2) e.company = 'Enter your company name';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setFormError(null);
    try {
      const newPhoto = photo && photo.uri !== saved.photo ? photo : null;
      if (now !== saved.answers || newPhoto) {
        const imageUrl = newPhoto ? await uploadPhoto(newPhoto.uri, 'profile-photos', newPhoto.mimeType) : undefined;
        await api('/users/me/details', { method: 'POST', body: { ...answers, imageUrl } });
        setSaved({ answers: now, photo: photo?.uri ?? null });
      }
      const next = await reload();
      if (next && homeFor(next.me, next.club) === '/onboarding/location') {
        // Opens on top of this screen, so going back finds the answers as they were left.
        router.push((await secure.get(LOCATION_ASKED)) ? '/onboarding/type' : '/onboarding/location');
      } else await goHome(reload);
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      footer={
        <BottomBar>
          <Button label="Continue" onPress={save} loading={busy} />
        </BottomBar>
      }
    >
      <TopBar title="Your details" onBack={() => setLeaving(true)} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add a photo"
        onPress={async () => {
          const [p] = await pickPhotos({ square: true });
          if (p) setPhoto(p);
        }}
        style={{ alignSelf: 'center', alignItems: 'center', marginVertical: space(4) }}
      >
        <Avatar uri={photo?.uri ?? me?.profile?.imageUrl} name={name || '+'} size={96} />
        <View style={{ position: 'absolute', right: 0, bottom: 24, backgroundColor: colors.primary, borderRadius: 16, padding: 6 }}>
          <Icon name="camera" size={16} />
        </View>
        <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: space(2) }}>
          Photo (Optional)
        </Txt>
      </Pressable>
      <Field
        label="Full name"
        value={name}
        onChangeText={edit('name', setName)}
        autoComplete="name"
        textContentType="name"
        error={errors.name}
        hint="Shown on your certificate. You can't change it later."
      />
      <PhoneField label="Mobile number" value={phone} onChange={(v) => (v.text === phone.text && v.country === phone.country ? undefined : edit('phone', setPhone)(v))} error={errors.phone} />
      <DateField label="Birthday" value={birthday} onChange={edit('birthday', setBirthday)} error={errors.birthday} />
      <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginBottom: space(2) }}>
        I am a
      </Txt>
      {TYPES.map((t) => (
        <SelectCard key={t.value} title={t.title} subtitle={t.subtitle} icon={t.icon} selected={type === t.value} onPress={() => edit('type', setType)(t.value)} />
      ))}
      {errors.type ? (
        <Txt v="bodySm" color={colors.error}>
          {errors.type}
        </Txt>
      ) : null}
      {type === 'CORPORATE' && <Field label="Company name" value={company} onChangeText={edit('company', setCompany)} error={errors.company} />}
      {canFollow ? (
        <View style={{ marginTop: space(2) }}>
          <InterestUniversityField value={interest} onChange={setInterest} />
        </View>
      ) : null}
      <Gap h={2} />
      <Field label="Invite code" optional value={invite} onChangeText={(t) => setInvite(t.toUpperCase())} autoCapitalize="characters" hint="From a friend who invited you." />
      {formError ? <Banner tone="error" title={formError} /> : null}
      <Popup visible={leaving} onClose={() => setLeaving(false)} icon="log-out" iconTone="info" title="Log out?" body="You haven’t finished signing up. To come back, you’ll sign in again.">
        <Button label="Keep going" onPress={() => setLeaving(false)} />
        <Button kind="ghost" label="Log out" onPress={() => void signOut()} />
      </Popup>
    </Screen>
  );
}
