import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import { DateField } from '@/components/DateField';
import { Banner, BottomBar, Button, Field, Icon, Row, Screen, SelectCard, Sheet, TopBar, Txt, useToast } from '@/components/ui';
import { api, uploadPhoto } from '@/lib/api';
import { checkers, withoutClub } from '@/lib/club';
import { isoDay } from '@/lib/format';
import { pickPhotos, Picked } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { colors, radius, space } from '@/lib/theme';
import type { GemActivity, GemClaim } from '@/lib/types';
import { useApi } from '@/lib/useApi';

const MAX_PHOTOS = 10;

// Gems 6 and 7: the claim form. Submit stays off until the required fields and a photo are in.
// No gem number field: the leader decides. Resubmitting opens the form prefilled.
export default function NewClaim() {
  const { resubmit } = useLocalSearchParams<{ resubmit?: string }>();
  const toast = useToast();
  const { club } = useSession();
  const noClub = withoutClub(club);
  const activities = useApi<{ activities: GemActivity[] }>('/gems/activities');
  const original = useApi<GemClaim>(resubmit ? `/gems/claims/${resubmit}` : null);
  const [activity, setActivity] = useState<GemActivity | null | 'OTHER'>(null);
  const [picker, setPicker] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState<string | null>(isoDay(new Date()));
  const [place, setPlace] = useState('');
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [photos, setPhotos] = useState<(Picked | { url: string })[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const o = original.data;
    if (!o) return;
    // Prefill once the claim being resubmitted has loaded.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTitle(o.title);
    setDescription(o.description);
    setDate(o.happenedOn.slice(0, 10));
    setPlace(o.locationName ?? '');
    setPhotos(o.photoUrls.map((url) => ({ url })));
    if (o.activity && activities.data) setActivity(activities.data.activities.find((a) => a.id === o.activity!.id) ?? 'OTHER');
    else setActivity('OTHER');
  }, [original.data, activities.data]);

  const claimable = (activities.data?.activities ?? []).filter((a) => a.kind === 'CLAIM');
  const ready = !!activity && title.trim() && description.trim() && date && photos.length > 0;

  async function addPhotos(camera: boolean) {
    const picked = await pickPhotos({ max: MAX_PHOTOS - photos.length, camera });
    setPhotos((p) => [...p, ...picked].slice(0, MAX_PHOTOS));
  }

  async function useMyLocation() {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return toast('Location is off', 'error');
    const pos = await Location.getCurrentPositionAsync({});
    setCoords({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
    if (!place) setPlace('My location');
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const urls: string[] = [];
      for (const p of photos) urls.push('url' in p ? p.url : await uploadPhoto(p.uri, 'gem-photos', p.mimeType));
      await api('/gems/claims', {
        method: 'POST',
        body: {
          activityId: activity && activity !== 'OTHER' ? activity.id : undefined,
          title: title.trim(),
          description: description.trim(),
          happenedOn: date,
          locationName: place.trim() || null,
          latitude: coords?.latitude ?? null,
          longitude: coords?.longitude ?? null,
          photoUrls: urls,
          resubmitOf: resubmit || undefined,
        },
      });
      toast(`Claim sent to ${checkers(club)}`);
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
          <Button label="Submit claim" disabled={!ready} loading={busy} onPress={submit} />
        </BottomBar>
      }
    >
      <TopBar title={resubmit ? 'Resubmit claim' : 'Submit a claim'} />
      <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginBottom: space(2) }}>
        What did you do?
      </Txt>
      <Pressable
        accessibilityRole="button"
        onPress={() => setPicker(true)}
        style={{ borderWidth: 1, borderColor: colors.input, borderRadius: radius.md, minHeight: 48, paddingHorizontal: space(4), flexDirection: 'row', alignItems: 'center', marginBottom: space(4) }}
      >
        <Txt v="bodyLg" color={activity ? colors.contrast : colors.placeholder} style={{ flex: 1 }} lines={1}>
          {activity === 'OTHER' ? 'Other act of kindness' : activity ? `${activity.name} (up to ${activity.gems} gems)` : 'Pick an activity'}
        </Txt>
        <Icon name="chevron-down" size={20} color={colors.mutedForeground} />
      </Pressable>
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} placeholder="e.g. Brought reusable bags for a shop" />
      <Field label="What happened" value={description} onChangeText={setDescription} multiline maxLength={2000} placeholder={noClub ? 'Tell us what you did' : 'Tell your leaders what you did'} />
      <DateField label="When" value={date} onChange={setDate} />
      <Field label="Where" optional value={place} onChangeText={setPlace} placeholder="Place name" />
      <Row style={{ marginTop: -space(2), marginBottom: space(4) }}>
        <Button kind="ghost" small label={coords ? 'Location added' : 'Use my location'} icon={<Icon name="map-pin" size={16} />} onPress={useMyLocation} />
      </Row>

      <Txt v="bodyMdStrong" color={colors.contrast} style={{ marginBottom: space(2) }}>
        Photos ({photos.length}/{MAX_PHOTOS})
      </Txt>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
        {photos.map((p, i) => (
          <View key={i}>
            <Image source={{ uri: 'url' in p ? p.url : p.uri }} style={{ width: 88, height: 88, borderRadius: radius.md, backgroundColor: colors.card }} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Remove photo"
              onPress={() => setPhotos((ps) => ps.filter((_, j) => j !== i))}
              style={{ position: 'absolute', top: 4, right: 4, backgroundColor: colors.surface, borderRadius: 12, padding: 2 }}
            >
              <Icon name="x" size={16} />
            </Pressable>
          </View>
        ))}
        {photos.length < MAX_PHOTOS && (
          <>
            <PhotoButton icon="image" label="Add" onPress={() => addPhotos(false)} />
            <PhotoButton icon="camera" label="Camera" onPress={() => addPhotos(true)} />
          </>
        )}
      </ScrollView>
      <Txt v="bodySm" color={colors.mutedForeground} style={{ marginTop: space(2), marginBottom: space(4) }}>
        At least 1 photo that shows what you did. Claims can’t be edited after you send them.
      </Txt>
      {error ? <Banner tone="error" title={error} /> : null}

      <Sheet visible={picker} onClose={() => setPicker(false)} title="Pick an activity">
        {claimable.map((a) => (
          <SelectCard
            key={a.id}
            title={a.name}
            subtitle={`${a.description ?? ''}${a.description ? ' · ' : ''}Up to ${a.gems} gems${a.compulsory ? ' · Required for awards' : ''}`}
            selected={activity !== 'OTHER' && activity?.id === a.id}
            onPress={() => {
              setActivity(a);
              if (!title) setTitle(a.name);
              setPicker(false);
            }}
          />
        ))}
        <SelectCard
          title="Other act of kindness"
          subtitle={`Something not on the list. ${noClub ? 'Our team' : 'Your leader'} decides the gems.`}
          selected={activity === 'OTHER'}
          onPress={() => {
            setActivity('OTHER');
            setPicker(false);
          }}
        />
      </Sheet>
    </Screen>
  );
}

function PhotoButton({ icon, label, onPress }: { icon: 'image' | 'camera'; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{ width: 88, height: 88, borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.mutedForeground, alignItems: 'center', justifyContent: 'center', gap: 4 }}
    >
      <Icon name={icon} size={22} />
      <Txt v="bodySm" color={colors.contrast}>
        {label}
      </Txt>
    </Pressable>
  );
}
