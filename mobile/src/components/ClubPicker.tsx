import { Image } from "expo-image";
import { useMemo, useState } from "react";
import { FlatList, Pressable, ScrollView, View } from "react-native";
import { api } from "@/lib/api";
import { CLUB_TYPE } from "@/lib/club";
import { useSession } from "@/lib/session";
import { colors, radius, space } from "@/lib/theme";
import type { ClubListItem, ClubType, District } from "@/lib/types";
import { useApi } from "@/lib/useApi";
import { LeavingNote, StillStudent, useStillStudent } from "./ClubChange";
import {
  Banner,
  Button,
  Chip,
  Empty,
  ErrorState,
  Field,
  Icon,
  ListSkeleton,
  Popup,
  Row,
  Sheet,
  Tag,
  Txt,
  useBottomGap,
} from "./ui";

/**
 * The clubs of one kind, at sign-up and for "Change club". Search plus chips; tapping a club asks to
 * confirm. A school that isn't listed can be suggested.
 */
export function ClubPicker({
  type,
  header,
  onDone,
}: {
  type: ClubType;
  header?: React.ReactNode;
  /** After joining, or after suggesting a school. The message is for the toast. */
  onDone: (message: string) => void;
}) {
  const { club: mine } = useSession();
  const current = mine?.current;
  const still = useStillStudent();
  const bottomGap = useBottomGap();
  const [q, setQ] = useState("");
  const [districtId, setDistrictId] = useState<string | null>(null);
  const [picked, setPicked] = useState<ClubListItem | null>(null);
  const [uniForm, setUniForm] = useState(false);
  const [faculty, setFaculty] = useState("");
  const [year, setYear] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [school, setSchool] = useState("");
  const [schoolDistrict, setSchoolDistrict] = useState<string | null>(null);

  const districts = useApi<District[]>("/districts");
  const clubs = useApi<ClubListItem[]>("/clubs", {
    type,
    districtId: districtId ?? undefined,
  });

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (clubs.data ?? []).filter(
      (c) =>
        !term ||
        c.name.toLowerCase().includes(term) ||
        (c.university ?? "").toLowerCase().includes(term) ||
        c.district.name.toLowerCase().includes(term),
    );
  }, [clubs.data, q]);

  async function join(club: ClubListItem, extra?: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      await api(`/clubs/${club.id}/join`, {
        method: "POST",
        body: extra ?? {},
      });
      if (type === "DISTRICT") await still.save();
      setPicked(null);
      setUniForm(false);
      onDone(
        current ? `You’re in ${club.name} now` : `Welcome to ${club.name}`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function suggest() {
    setBusy(true);
    setError(null);
    try {
      const name = school.trim();
      const r = await api<{ status: "ACTIVE" | "SCHOOL_REQUESTED" }>(
        "/clubs/me/school",
        { method: "POST", body: { name, districtId: schoolDistrict } },
      );
      setSuggesting(false);
      onDone(
        r.status === "ACTIVE"
          ? `${name} already has a club. Welcome!`
          : `Thanks! We’ll tell you when ${name} has a club`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function openSuggest() {
    setError(null);
    setSchool(q.trim());
    setSchoolDistrict(districtId);
    setSuggesting(true);
  }

  const isUni = type === "UNIVERSITY";
  const isSchool = type === "SCHOOL";

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: space(4) }}>
        {header}
        <Field
          label="Search"
          placeholder={isSchool ? "Search schools" : "Search clubs"}
          value={q}
          onChangeText={setQ}
          autoCorrect={false}
        />
      </View>
      <View style={{ minHeight: 52 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{
            gap: space(2),
            paddingHorizontal: space(4),
            alignItems: "center",
          }}
        >
          <Chip
            label="All districts"
            selected={!districtId}
            onPress={() => setDistrictId(null)}
          />
          {(districts.data ?? []).map((d) => (
            <Chip
              key={d.id}
              label={d.name}
              selected={districtId === d.id}
              onPress={() => setDistrictId(d.id)}
            />
          ))}
        </ScrollView>
      </View>
      {clubs.loading ? (
        <View style={{ paddingHorizontal: space(4) }}>
          <ListSkeleton rows={5} h={72} />
        </View>
      ) : clubs.error ? (
        <ErrorState message={clubs.error.message} onRetry={clubs.reload} />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(c) => c.id}
          contentContainerStyle={{
            paddingHorizontal: space(4),
            paddingBottom: space(8) + bottomGap,
            gap: space(3),
          }}
          ListEmptyComponent={
            <Empty
              icon="search"
              title={isSchool ? "No school found" : "No clubs found"}
              body={
                isSchool
                  ? "Add your school below and we’ll look into opening its club."
                  : "Try another name or district."
              }
            />
          }
          ListFooterComponent={
            isSchool ? (
              <Button
                kind="outline"
                label="My school isn’t listed"
                onPress={openSuggest}
              />
            ) : undefined
          }
          renderItem={({ item }) => {
            const isMine = item.id === current?.clubId;
            return (
              <Pressable
                accessibilityRole="button"
                disabled={isMine}
                onPress={() => {
                  setError(null);
                  setPicked(item);
                }}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: space(3),
                  padding: space(3),
                  borderRadius: radius.lg,
                  borderWidth: 1,
                  borderColor: isMine ? colors.contrast : colors.border,
                  backgroundColor: isMine ? colors.accent : colors.surface,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                {item.logoUrl ? (
                  <Image
                    source={{ uri: item.logoUrl }}
                    style={{ width: 48, height: 48, borderRadius: radius.md }}
                  />
                ) : (
                  <View
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: radius.md,
                      backgroundColor: colors.card,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Icon
                      name={CLUB_TYPE[item.type].icon}
                      size={22}
                    />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Txt v="bodyLgStrong" color={colors.contrast} lines={2}>
                    {item.name}
                  </Txt>
                  <Txt
                    v="bodySm"
                    color={colors.mutedForeground}
                    lines={1}
                    style={{ marginTop: 4 }}
                  >
                    {item.district.name} · {item.volunteerCount}{" "}
                    {item.volunteerCount === 1 ? "Volunteer" : "Volunteers"}
                  </Txt>
                </View>
                {isMine ? (
                  <Tag label="Current" tone="navy" />
                ) : (
                  <Icon
                    name="chevron-right"
                    size={20}
                    color={colors.mutedForeground}
                  />
                )}
              </Pressable>
            );
          }}
        />
      )}

      <Popup
        visible={!!picked && !uniForm}
        onClose={() => setPicked(null)}
        icon="users"
        title={`Join ${picked?.name}?`}
        body={
          isUni
            ? "You can start joining projects straight away. Later, verify your student profile with your university email or student ID to download your certificate and letters."
            : "You can start joining projects straight away."
        }
      >
        <LeavingNote />
        {type === "DISTRICT" ? (
          <StillStudent value={still.value} onChange={still.set} />
        ) : null}
        {error ? <Banner tone="error" title={error} /> : null}
        <Button
          label={
            isUni ? "Continue" : "Join club"
          }
          loading={busy}
          onPress={() => (isUni ? setUniForm(true) : picked && join(picked))}
        />
        <Button kind="ghost" label="Cancel" onPress={() => setPicked(null)} />
      </Popup>

      <Sheet
        visible={uniForm}
        onClose={() => setUniForm(false)}
        title="Your studies"
      >
        <Field
          label="Faculty"
          value={faculty}
          onChangeText={setFaculty}
          placeholder="e.g. Engineering"
        />
        <Field
          label="Year of study"
          value={year}
          onChangeText={(t) => setYear(t.replace(/\D/g, "").slice(0, 2))}
          keyboardType="number-pad"
          placeholder="1"
        />
        {error ? <Banner tone="error" title={error} /> : null}
        <Row style={{ marginTop: space(2) }}>
          <Button
            label="Join club"
            style={{ flex: 1 }}
            loading={busy}
            disabled={!faculty.trim() || !Number(year)}
            onPress={() =>
              picked &&
              join(picked, {
                faculty: faculty.trim(),
                studyYear: Number(year),
              })
            }
          />
        </Row>
      </Sheet>

      <Sheet
        visible={suggesting}
        onClose={() => setSuggesting(false)}
        title="Add your school"
      >
        <Txt style={{ marginBottom: space(4) }}>
          {current
            ? `We’ll look into opening a club for your school. You stay in ${current.clubName} until then, and move when it opens.`
            : "We’ll look into opening a club for your school. You can join projects meanwhile, and you’re in the club when it opens."}
        </Txt>
        <Field
          label="School name"
          value={school}
          onChangeText={setSchool}
          placeholder="The full name of your school"
          maxLength={120}
          autoCapitalize="words"
        />
        <Txt
          v="bodyMdStrong"
          color={colors.contrast}
          style={{ marginBottom: space(2) }}
        >
          District
        </Txt>
        <Row gap={2} style={{ flexWrap: "wrap", marginBottom: space(4) }}>
          {(districts.data ?? []).map((d) => (
            <Chip
              key={d.id}
              label={d.name}
              selected={schoolDistrict === d.id}
              onPress={() => setSchoolDistrict(d.id)}
            />
          ))}
        </Row>
        {error ? <Banner tone="error" title={error} /> : null}
        <Button
          label="Add my school"
          loading={busy}
          disabled={school.trim().length < 3 || !schoolDistrict}
          onPress={suggest}
        />
      </Sheet>
    </View>
  );
}
