"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import type { ProjectVolunteers } from "@/lib/types";

/**
 * Monitor (chapter leader journey 4, "coming later"): the check-in zones with their radius and a pin
 * for every Volunteer who checked in. Green = checked in, navy = checked out.
 */
export function MonitorMap({ data }: { data: ProjectVolunteers }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const fitted = useRef(false);
  const zones = data.zones ?? [];

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !box.current || !zones.length) return;
      if (!map.current) {
        map.current = L.map(box.current, { scrollWheelZoom: false }).setView(
          [zones[0].latitude, zones[0].longitude],
          16,
        );
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: "© OpenStreetMap contributors",
        }).addTo(map.current);
        layer.current = L.layerGroup().addTo(map.current);
      }
      const group = layer.current!;
      group.clearLayers();
      const bounds: Array<[number, number]> = [];
      for (const z of zones) {
        L.circle([z.latitude, z.longitude], {
          radius: z.radiusM,
          color: "#082E45",
          weight: 2,
          fillOpacity: 0.08,
        })
          .bindTooltip(`${z.name} · ${z.radiusM} m check-in radius`)
          .addTo(group);
        bounds.push([z.latitude, z.longitude]);
      }
      for (const v of data.volunteers) {
        const a = v.attendance;
        if (!a || a.checkInLat == null || a.checkInLng == null) continue;
        const out = Boolean(a.checkedOutAt);
        L.circleMarker([a.checkInLat, a.checkInLng], {
          radius: 7,
          color: "#ffffff",
          weight: 2,
          fillColor: out ? "#082E45" : "#16a34a",
          fillOpacity: 1,
        })
          .bindTooltip(
            `${v.name} · ${out ? "checked out" : "checked in"}${a.distanceM != null ? ` · ${a.distanceM} m from the pin` : ""}`,
          )
          .addTo(group);
        bounds.push([a.checkInLat, a.checkInLng]);
      }
      if (!fitted.current && bounds.length > 1) {
        map.current.fitBounds(bounds, { padding: [32, 32], maxZoom: 17 });
        fitted.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [data, zones]);

  useEffect(
    () => () => {
      map.current?.remove();
      map.current = null;
    },
    [],
  );

  if (!zones.length) return null;
  return (
    <div className="space-y-2">
      <div
        ref={box}
        className="h-80 w-full overflow-hidden rounded-md border"
        aria-label="Map of check-ins"
      />
      <p className="text-body-sm text-muted-foreground">
        Circles show the check-in radius. Green pins: checked in. Navy pins:
        checked out. Volunteers marked as here by a leader have no pin.
      </p>
    </div>
  );
}
