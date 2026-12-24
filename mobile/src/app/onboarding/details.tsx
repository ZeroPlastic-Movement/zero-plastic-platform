import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { DateField } from '@/components/DateField';
import { InterestUniversityField } from '@/components/InterestUniversityField';
import { Avatar, Banner, BottomBar, Button, Field, Gap, Icon, Screen, SelectCard, TopBar, Txt } from '@/components/ui';
import { api, uploadPhoto } from '@/lib/api';
import { pickPhotos } from '@/lib/photos';
import { goHome, useSession } from '@/lib/session';
import { colors, space } from '@/lib/theme';
import type { InterestClub, VolunteerType } from '@/lib/types';

const TYPES: { value: VolunteerType; title: string; subtitle: string; icon: 'book-open' | 'briefcase' | 'home' | 'user' }[] = [
  { value: 'UNIVERSITY_STUDENT', title: 'University student', subtitle: 'You can join your university club or a district club', icon: 'book-open' },
  { value: 'PROFESSIONAL', title: 'Professional', subtitle: 'You join your district club', icon: 'briefcase' },
  { value: 'CORPORATE', title: 'Corporate employee', subtitle: 'You join your district club', icon: 'home' },
  { value: 'OTHER', title: 'Other', subtitle: 'You join your district club', icon: 'user' },
];

// Onboarding 5: Your details. The name locks after sign-up because it prints on the certificate.
export default function Details() {
  const { me, reload, signOut } = useSession();
  const [name, setName] = useState(me?.profile?.name ?? '');
  const [phone, setPhone] = useState(me?.phone ?? '');
  const [birthday, setBirthday] = useState<string | null>(me?.profile?.birthday?.slice(0, 10) ?? null);
  const [type, setType] = useState<VolunteerType | null>(me?.profile?.volunteerType ?? null);
  const [company, setCompany] = useState(me?.profile?.companyName ?? '');
  const [interest, setInterest] = useState<InterestClub | null>(null);
  const [invite, setInvite] = useState('');
  const [photo, setPhoto] = useState<{ uri: string; mimeType: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const e: Record<string, string> = {};
    if (name.trim().length < 2) e.name = 'Enter your full name';
    if (!/^\+?[0-9 ()-]{6,25}$/.test(phone.trim())) e.phone = 'Enter a valid mobile number';
    if (!birthday) e.birthday = 'Enter your birthday';
    else if (new Date(birthday) > new Date()) e.birthday = 'Your birthday must be in the past';
    if (!type) e.type = 'Pick what describes you';
    if (type === 'CORPORATE' && company.trim().length < 2) e.company = 'Enter your company name';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setFormError(null);
    try {
      let imageUrl: string | undefined;
      if (photo) imageUrl = await uploadPhoto(photo.uri, 'profile-photos', photo.mimeType);
      await api('/users/me/details', {
        method: 'POST',
        body: {
          name: name.trim(),
          phone: phone.trim(),
          birthday,
          volunteerType: type,
          companyName: type === 'CORPORATE' ? company.trim() : undefined,
          imageUrl,
          interestClubId: type !== 'UNIVERSITY_STUDENT' && interest ? interest.id : undefined,
          inviteCode: invite.trim() || undefined,
        },
      });
      await goHome(reload);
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
      <TopBar title="Your details" onBack={() => void signOut()} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add a photo"
        onPress={async () => {
          const [p] = await pickPhotos({ square: true });
          if (p) setPhoto(p);
        }}
        style={{ alignSelf: 'center', alignItems: 'center', marginVertical: space(4) }}
      >
        <Avatar uri={photo?.uri} name={name || '+'} size={96} />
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
        onChangeText={setName}
        autoComplete="name"
        textContentType="name"
        error={errors.name}
        hint="Shown on your certificate. You can't change it later."
      />
      <Field label="Mobile number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+94 77 123 4567" autoComplete="tel" error={errors.phone} />
      <DateField label="Birthday" value={birthday} onChange={setBirthday} error={errors.birthday} />
      <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginBottom: space(2) }}>
        I am a
      </Txt>
      {TYPES.map((t) => (
        <SelectCard key={t.value} title={t.title} subtitle={t.subtitle} icon={t.icon} selected={type === t.value} onPress={() => setType(t.value)} />
      ))}
      {errors.type ? (
        <Txt v="bodySm" color={colors.error}>
          {errors.type}
        </Txt>
      ) : null}
      {type === 'CORPORATE' && <Field label="Company name" value={company} onChangeText={setCompany} error={errors.company} />}
      {type && type !== 'UNIVERSITY_STUDENT' ? (
        <View style={{ marginTop: space(2) }}>
          <InterestUniversityField value={interest} onChange={setInterest} />
        </View>
      ) : null}
      <Gap h={2} />
      <Field label="Invite code" optional value={invite} onChangeText={(t) => setInvite(t.toUpperCase())} autoCapitalize="characters" hint="From a friend who invited you." />
      {formError ? <Banner tone="error" title={formError} /> : null}
    </Screen>
  );
}
