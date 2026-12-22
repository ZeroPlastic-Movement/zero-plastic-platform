import { Image } from "expo-image";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { dayDate, duration, organiserName, time } from "@/lib/format";
import { colors, radius, space } from "@/lib/theme";
import type { Project } from "@/lib/types";
import { Icon, Meta, Row, Tag, Txt } from "./ui";

export type PastLabel = "Attended" | "Missed" | "Ended" | "Cancelled";

export function rsvpOf(p: Pick<Project, "myRsvp">): "GOING" | "CANT_GO" | null {
  const r = p.myRsvp;
  if (!r) return null;
  return typeof r === "string" ? r : r.status;
}

export function ProjectCover({
  uri,
  height = 180,
  rounded = true,
}: {
  uri: string | null;
  height?: number;
  rounded?: boolean;
}) {
  return uri ? (
    <Image
      source={{ uri }}
      style={{
        height,
        width: "100%",
        borderTopLeftRadius: rounded ? radius.lg : 0,
        borderTopRightRadius: rounded ? radius.lg : 0,
      }}
      contentFit="cover"
    />
  ) : (
    <View
      style={[
        s.placeholder,
        {
          height,
          borderTopLeftRadius: rounded ? radius.lg : 0,
          borderTopRightRadius: rounded ? radius.lg : 0,
        },
      ]}
    >
      <Icon name="sun" size={40} color={colors.primary} />
    </View>
  );
}

/** Project card used on Home and in the Projects tab (component states from the journey screens). */
export function ProjectCard({
  project,
  past,
  width,
  footer,
}: {
  project: Project;
  past?: PastLabel | null;
  width?: number;
  footer?: React.ReactNode;
}) {
  const going = rsvpOf(project) === "GOING";
  const live =
    project.status === "LIVE" ||
    (new Date(project.startAt) <= new Date() &&
      new Date(project.endAt) > new Date() &&
      project.status !== "CANCELLED" &&
      project.status !== "SUSPENDED");
  return (
    <View style={[s.card, width ? { width } : null]}>
      <Pressable
        accessibilityRole="button"
        onPress={() =>
          router.push({ pathname: "/project/[id]", params: { id: project.id } })
        }
        style={({ pressed }) => [pressed && { opacity: 0.9 }]}
      >
        <ProjectCover uri={project.coverUrl} height={width ? 150 : 160} />
        <View style={{ padding: space(4), gap: space(2) }}>
          <Row gap={2} style={{ flexWrap: "wrap" }}>
            {project.status === "SUSPENDED" ? (
              <Tag label="Suspended" tone="error" />
            ) : past ? (
              <Tag
                label={past}
                tone={
                  past === "Attended"
                    ? "success"
                    : past === "Missed"
                      ? "amber"
                      : past === "Cancelled"
                        ? "muted"
                        : "outline"
                }
              />
            ) : project.status === "CANCELLED" ? (
              <Tag label="Cancelled" tone="muted" />
            ) : live ? (
              <Tag label="Live" tone="brand" />
            ) : null}
            {!past && going && project.status !== "CANCELLED" ? (
              <Tag label="Going" tone="navy" />
            ) : null}
            {project.format === "ONLINE" ? (
              <Tag label="Online" tone="info" />
            ) : null}
            {project.hostedByOtherClub && project.club ? (
              <Tag label={`Hosted by ${project.club.name}`} tone="outline" />
            ) : null}
            {project.isNational ? <Tag label="National" tone="accent" /> : null}
          </Row>
          <Txt v="headingSm" color={colors.contrast} lines={2}>
            {project.title}
          </Txt>
          {project.isNational ? (
            <Txt v="bodySm" color={colors.mutedForeground} lines={2}>
              Organised by {organiserName(project)}
            </Txt>
          ) : null}
          {project.format === "IN_PERSON" && project.locationName ? (
            <Meta icon="map-pin" label={project.locationName} />
          ) : null}
          <Row gap={4} style={{ flexWrap: "wrap" }}>
            <Meta icon="calendar" label={dayDate(project.startAt)} />
            <Meta icon="clock" label={time(project.startAt)} />
            <Meta icon="watch" label={duration(project.durationMinutes)} />
          </Row>
        </View>
      </Pressable>
      {footer ? (
        <View style={{ paddingHorizontal: space(4), paddingBottom: space(4) }}>
          {footer}
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: "hidden",
  },
  placeholder: {
    width: "100%",
    backgroundColor: colors.brandDark,
    alignItems: "center",
    justifyContent: "center",
  },
});
