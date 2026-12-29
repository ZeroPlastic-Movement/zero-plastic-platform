import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { InterestUniversityField } from '@/components/InterestUniversityField';
import { PhoneField } from '@/components/PhoneField';
import { Avatar, Banner, BottomBar, Button, Chip, Field, Icon, LinkText, Row, Screen, TopBar, Txt, useToast } from '@/components/ui';
import { api, uploadPhoto } from '@/lib/api';
import { canFollowUniversity } from '@/lib/club';
import { fullNumber, phoneEntry, phoneError } from '@/lib/phone';
import { pickPhotos, Picked } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { colors, space } from '@/lib/theme';
import { useApi } from '@/lib/useApi';

// My Profile 2: photo and mobile can change; so can the name, and the name on the certificate.
export default function EditProfile() {
  const { me, club, reload } = useSession();
  const toast = useToast();
  const options = useApi<{ skills: string[]; causes: string[] }>('/projects/options');
  const [name, setName] = useState(me?.profile?.name ?? '');
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  // Empty: the certificate prints the full name.
  const [certificateName, setCertificateName] = useState(me?.profile?.certificateName ?? '');
  const [certificateProblem, setCertificateProblem] = useState<string | null>(null);
  const [phone, setPhone] = useState(() => phoneEntry(me?.phone));
  const [phoneProblem, setPhoneProblem] = useState<string | null>(null);
  const [skills, setSkills] = useState<string[]>(me?.profile?.skills ?? []);
  const [interests, setInterests] = useState<string[]>(me?.profile?.interests ?? []);
  const [interest, setInterest] = useState(me?.profile?.interestClub ?? null);
  const canFollow = canFollowUniversity(me, club);
  const [photo, setPhoto] = useState<Picked | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = (list: string[], set: (l: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function save() {
    const mobile = fullNumber(phone);
    const fullName = name.trim();
    const onCertificate = certificateName.trim();
    setNameProblem(fullName.length < 2 ? 'Enter your full name' : null);
    setCertificateProblem(onCertificate.length === 1 ? 'Enter the full name for your certificate, or leave it empty' : null);
    if (fullName.length < 2 || onCertificate.length === 1) return;
    // An account without a number can still save the rest.
    if (!mobile && (phone.text.trim() || me?.phone)) return setPhoneProblem(phoneError(phone));
    setBusy(true);
    setError(null);
    try {
      const imageUrl = photo ? await uploadPhoto(photo.uri, 'profile-photos', photo.mimeType) : undefined;
      await api('/users/me', { method: 'PATCH', body: { ...(fullName !== me?.profile?.name ? { name: fullName } : {}), ...(onCertificate !== (me?.profile?.certificateName ?? '') ? { certificateName: onCertificate } : {}), ...(mobile && mobile !== me?.phone ? { phone: mobile } : {}), skills, interests, ...(canFollow ? { interestClubId: interest?.id ?? null } : {}), ...(imageUrl ? { imageUrl } : {}) } });
      await reload();
      toast('Profile saved');
      router.back();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      footer={
        <BottomBar>
          <Button label="Save" loading={busy} onPress={save} />
        </BottomBar>
      }
    >
      <TopBar title="Edit profile" />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Change photo"
        onPress={async () => {
          const [p] = await pickPhotos({ square: true });
          if (p) setPhoto(p);
        }}
        style={{ alignSelf: 'center', marginVertical: space(4) }}
      >
        <Avatar uri={photo?.uri ?? me?.profile?.imageUrl} name={me?.profile?.name} size={96} />
        <View style={{ position: 'absolute', right: 0, bottom: 0, backgroundColor: colors.primary, borderRadius: 16, padding: 6 }}>
          <Icon name="camera" size={16} />
        </View>
      </Pressable>
      <Field
        label="Full name"
        value={name}
        onChangeText={(t) => {
          setName(t);
          setNameProblem(null);
        }}
        autoComplete="name"
        textContentType="name"
        maxLength={120}
        error={nameProblem}
        hint="Other Volunteers and your club’s leaders see this name."
      />
      <Field
        label="Name on your certificate"
        optional
        value={certificateName}
        onChangeText={(t) => {
          setCertificateName(t);
          setCertificateProblem(null);
        }}
        autoCorrect={false}
        maxLength={80}
        placeholder={name.trim()}
        error={certificateProblem}
        hint="Write it exactly as it should be printed. Leave it empty to use your full name."
      />
      {me?.needsEmail ? (
        <View style={{ marginBottom: space(4) }}>
          <Field label="Email" value={me.email ? 'Hidden by Apple' : 'Not added'} editable={false} />
          <LinkText label="Add your usual email" onPress={() => router.push('/add-email')} />
        </View>
      ) : (
        <Field label="Email" value={me?.email ?? ''} editable={false} hint="This is the email you sign in with." />
      )}
      <PhoneField
        label="Mobile number"
        value={phone}
        onChange={(v) => {
          if (v.text !== phone.text || v.country !== phone.country) setPhoneProblem(null);
          setPhone(v);
        }}
        error={phoneProblem}
      />
      {canFollow ? <InterestUniversityField value={interest} onChange={setInterest} /> : null}
      <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginBottom: space(2) }}>
        Skills <Txt color={colors.mutedForeground}>(Optional)</Txt>
      </Txt>
      <Row gap={2} style={{ flexWrap: 'wrap', marginBottom: space(5) }}>
        {(options.data?.skills ?? []).map((s) => (
          <Chip key={s} label={s} selected={skills.includes(s)} onPress={() => toggle(skills, setSkills, s)} />
        ))}
      </Row>
      <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginBottom: space(2) }}>
        Causes you care about <Txt color={colors.mutedForeground}>(Optional)</Txt>
      </Txt>
      <Row gap={2} style={{ flexWrap: 'wrap', marginBottom: space(5) }}>
        {(options.data?.causes ?? []).map((s) => (
          <Chip key={s} label={s} selected={interests.includes(s)} onPress={() => toggle(interests, setInterests, s)} />
        ))}
      </Row>
      {error ? <Banner tone="error" title={error} /> : null}
    </Screen>
  );
}
