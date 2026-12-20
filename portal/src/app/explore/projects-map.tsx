"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import type { Map as LeafletMap, CircleMarker } from "leaflet";
import type { PublicProject } from "./types";

const SRI_LANKA: [number, number] = [7.8731, 80.7718];

/** OpenStreetMap with one dot per in-person project (and per extra check-in point). */
export function ProjectsMap({
  projects,
  selectedId,
  onSelect,
}: {
  projects: PublicProject[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const dots = useRef<Array<{ id: string; dot: CircleMarker }>>([]);
  const select = useRef(onSelect);
  useEffect(() => {
    select.current = onSelect;
  }, [onSelect]);

  // Create the map once, then redraw dots when the list changes.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !box.current) return;
      if (!map.current) {
        map.current = L.map(box.current, { scrollWheelZoom: false }).setView(
          SRI_LANKA,
          7,
        );
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 18,
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        }).addTo(map.current);
      }
      dots.current.forEach(({ dot }) => dot.remove());
      dots.current = [];
      const now = Date.now();
      const points: [number, number][] = [];
      for (const p of projects) {
        const places = [
          p.latitude != null && p.longitude != null
            ? { name: p.locationName, lat: p.latitude, lng: p.longitude }
            : null,
          ...p.sites.map((s) => ({
            name: s.name,
            lat: s.latitude,
            lng: s.longitude,
          })),
        ].filter((x): x is { name: string | null; lat: number; lng: number } =>
          Boolean(x),
        );
        const past = p.endAt ? new Date(p.endAt).getTime() < now : false;
        for (const place of places) {
          const dot = L.circleMarker([place.lat, place.lng], {
            radius: 9,
            weight: 2,
            color: "#ffffff",
            fillColor: past ? "#85807A" : "#8BBA35",
            fillOpacity: 1,
          })
            .addTo(map.current)
            .bindTooltip(p.title ?? "Project")
            .on("click", () => select.current(p.id));
          dots.current.push({ id: p.id, dot });
          points.push([place.lat, place.lng]);
        }
      }
      if (points.length)
        map.current.fitBounds(points, { padding: [40, 40], maxZoom: 12 });
    })();
    return () => {
      cancelled = true;
    };
  }, [projects]);

  useEffect(() => {
    for (const { id, dot } of dots.current) {
      dot.setStyle({
        radius: id === selectedId ? 13 : 9,
        weight: id === selectedId ? 3 : 2,
      });
      if (id === selectedId) dot.bringToFront();
    }
  }, [selectedId]);

  useEffect(
    () => () => {
      map.current?.remove();
      map.current = null;
    },
    [],
  );

  return (
    <div
      ref={box}
      className="h-full min-h-[360px] w-full rounded-lg"
      role="region"
      aria-label="Map of projects"
    />
  );
}
