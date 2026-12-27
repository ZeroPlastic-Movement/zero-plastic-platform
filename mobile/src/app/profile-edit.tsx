import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { InterestUniversityField } from '@/components/InterestUniversityField';
import { PhoneField } from '@/components/PhoneField';
import { Avatar, Banner, BottomBar, Button, Chip, Field, Icon, Row, Screen, TopBar, Txt, useToast } from '@/components/ui';
import { api, uploadPhoto } from '@/lib/api';
import { fullNumber, phoneEntry, phoneError } from '@/lib/phone';
import { pickPhotos, Picked } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { colors, space } from '@/lib/theme';
import { useApi } from '@/lib/useApi';

// My Profile 2: photo and mobile can change; the name is locked (it prints on the certificate).
export default function EditProfile() {
  const { me, club, reload } = useSession();
  const toast = useToast();
  const options = useApi<{ skills: string[]; causes: string[] }>('/projects/options');
  const [phone, setPhone] = useState(() => phoneEntry(me?.phone));
  const [phoneProblem, setPhoneProblem] = useState<string | null>(null);
  const [skills, setSkills] = useState<string[]>(me?.profile?.skills ?? []);
  const [interests, setInterests] = useState<string[]>(me?.profile?.interests ?? []);
  const [interest, setInterest] = useState(me?.profile?.interestClub ?? null);
  // University students have their own university club.
  const canFollow = me?.profile?.volunteerType !== 'UNIVERSITY_STUDENT' && club?.current?.clubType !== 'UNIVERSITY';
  const [photo, setPhoto] = useState<Picked | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = (list: string[], set: (l: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function save() {
    const mobile = fullNumber(phone);
    // An account without a number can still save the rest.
    if (!mobile && (phone.text.trim() || me?.phone)) return setPhoneProblem(phoneError(phone));
    setBusy(true);
    setError(null);
    try {
      const imageUrl = photo ? await uploadPhoto(photo.uri, 'profile-photos', photo.mimeType) : undefined;
      await api('/users/me', { method: 'PATCH', body: { ...(mobile && mobile !== me?.phone ? { phone: mobile } : {}), skills, interests, ...(canFollow ? { interestClubId: interest?.id ?? null } : {}), ...(imageUrl ? { imageUrl } : {}) } });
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
      <Field label="Full name" value={me?.profile?.name ?? ''} editable={false} hint="Your name prints on your certificate, so it can’t be changed here. Ask your club’s leaders if it’s wrong." />
      <Field label="Email" value={me?.email ?? ''} editable={false} hint="This is the email you sign in with." />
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
