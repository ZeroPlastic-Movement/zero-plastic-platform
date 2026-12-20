import { Image } from "expo-image";
import { useMemo, useState } from "react";
import { FlatList, Pressable, ScrollView, View } from "react-native";
import { api } from "@/lib/api";
import { colors, radius, space } from "@/lib/theme";
import type { ClubListItem, ClubType, District } from "@/lib/types";
import { useApi } from "@/lib/useApi";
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
} from "./ui";

/**
 * The club list used in onboarding (Pick district / university club), Switch club and
 * "Removed, pick a club". Search plus chips; tapping a club asks to confirm.
 */
export function ClubPicker({
  type,
  currentClubId,
  mode,
  header,
  onJoined,
  allowTypeFilter,
}: {
  type?: ClubType;
  currentClubId?: string | null;
  mode: "join" | "switch";
  header?: React.ReactNode;
  onJoined: (result: {
    status: "ACTIVE" | "PENDING";
    club: ClubListItem;
  }) => void;
  allowTypeFilter?: boolean;
}) {
  const [q, setQ] = useState("");
  const [districtId, setDistrictId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<ClubType | null>(type ?? null);
  const [picked, setPicked] = useState<ClubListItem | null>(null);
  const [uniForm, setUniForm] = useState(false);
  const [faculty, setFaculty] = useState("");
  const [year, setYear] = useState("");
  const [uniEmail, setUniEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const districts = useApi<District[]>("/districts");
  const clubs = useApi<ClubListItem[]>("/clubs", {
    type: typeFilter ?? undefined,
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
      const r = await api<{ status: "ACTIVE" | "PENDING" }>(
        `/clubs/${club.id}/join`,
        { method: "POST", body: extra ?? {} },
      );
      setPicked(null);
      setUniForm(false);
      onJoined({ status: r.status, club });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const isUni = picked?.type === "UNIVERSITY";

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: space(4) }}>
        {header}
        <Field
          label="Search"
          placeholder="Search clubs"
          value={q}
          onChangeText={setQ}
          autoCorrect={false}
        />
      </View>
      <View style={{ height: 52 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{
            gap: space(2),
            paddingHorizontal: space(4),
            alignItems: "center",
          }}
        >
          {allowTypeFilter && (
            <>
              <Chip
                label="All types"
                selected={!typeFilter}
                onPress={() => setTypeFilter(null)}
              />
              <Chip
                label="District"
                selected={typeFilter === "DISTRICT"}
                onPress={() => setTypeFilter("DISTRICT")}
              />
              <Chip
                label="University"
                selected={typeFilter === "UNIVERSITY"}
                onPress={() => setTypeFilter("UNIVERSITY")}
              />
              <View
                style={{
                  width: 1,
                  backgroundColor: colors.border,
                  marginHorizontal: space(1),
                }}
              />
            </>
          )}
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
            paddingBottom: space(8),
            gap: space(3),
          }}
          ListEmptyComponent={
            <Empty
              icon="search"
              title="No clubs found"
              body="Try another name or district."
            />
          }
          renderItem={({ item }) => {
            const current = item.id === currentClubId;
            return (
              <Pressable
                accessibilityRole="button"
                disabled={current}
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
                  borderColor: current ? colors.contrast : colors.border,
                  backgroundColor: current ? colors.accent : colors.surface,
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
                      name={item.type === "UNIVERSITY" ? "book-open" : "map"}
                      size={22}
                    />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Txt v="bodyLgStrong" color={colors.contrast} lines={1}>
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
                {current ? (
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
        icon={isUni ? "send" : "users"}
        title={
          isUni
            ? `Ask to join ${picked?.name}?`
            : mode === "switch"
              ? `Switch to ${picked?.name}?`
              : `Join ${picked?.name}?`
        }
        body={
          isUni
            ? "The club’s leaders review your request. We’ll let you know when they reply."
            : mode === "switch"
              ? "You move straight away. Your points and gems stay the same, and RSVPs to your old club’s upcoming projects are cancelled."
              : "You can start joining projects straight away."
        }
      >
        {error ? <Banner tone="error" title={error} /> : null}
        <Button
          label={
            isUni ? "Continue" : mode === "switch" ? "Switch" : "Join club"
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
        <Field
          label="University email"
          optional
          value={uniEmail}
          onChangeText={setUniEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          hint="Helps leaders confirm you study there."
        />
        {error ? <Banner tone="error" title={error} /> : null}
        <Row style={{ marginTop: space(2) }}>
          <Button
            label="Send request"
            style={{ flex: 1 }}
            loading={busy}
            disabled={!faculty.trim() || !Number(year)}
            onPress={() =>
              picked &&
              join(picked, {
                faculty: faculty.trim(),
                studyYear: Number(year),
                universityEmail: uniEmail.trim() || undefined,
              })
            }
          />
        </Row>
      </Sheet>
    </View>
  );
}
