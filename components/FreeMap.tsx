"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { VehicleType } from "@/lib/supabase";

export interface MapPoint {
  lat: number;
  lng: number;
  label?: string;
}

export interface RiderMapPoint extends MapPoint {
  vehicleType?: VehicleType;
}

interface FreeMapProps {
  pickup: MapPoint | null;
  drop?: MapPoint | null;
  rider?: RiderMapPoint | null;
  routeCoords?: [number, number][];
  onSelectDrop?: (lat: number, lng: number) => void;
  className?: string;
}

function createPinIcon(color: string, label: string, pulse = false) {
  return L.divIcon({
    className: "crwo-div-icon",
    html: `
      <div style="position:relative;display:flex;align-items:center;justify-content:center;width:30px;height:30px;">
        ${
          pulse
            ? `<span style="position:absolute;inset:0;border-radius:9999px;background:${color};opacity:0.35;animation:ping 1.6s cubic-bezier(0,0,0.2,1) infinite;"></span>`
            : ""
        }
        <div style="position:relative;width:26px;height:26px;border-radius:9999px;background:${color};border:2.5px solid #020617;box-shadow:0 4px 12px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;color:#020617;font-size:11px;font-weight:800;letter-spacing:-0.02em;">
          ${label}
        </div>
      </div>
    `,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -14],
  });
}

function createRiderVehicleIcon(vehicleType: VehicleType = "bike") {
  const emoji =
    vehicleType === "cab" ? "🚗" : vehicleType === "auto" ? "🛺" : "🛵";
  return L.divIcon({
    className: "crwo-div-icon",
    html: `
      <div style="position:relative;display:flex;align-items:center;justify-content:center;width:36px;height:36px;">
        <span style="position:absolute;inset:0;border-radius:9999px;background:#f59e0b;opacity:0.35;animation:ping 1.4s cubic-bezier(0,0,0.2,1) infinite;"></span>
        <div style="position:relative;width:30px;height:30px;border-radius:9999px;background:#fbbf24;border:2.5px solid #020617;box-shadow:0 4px 14px rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;font-size:15px;">
          ${emoji}
        </div>
      </div>
    `,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    popupAnchor: [0, -16],
  });
}

export default function FreeMap({
  pickup,
  drop = null,
  rider = null,
  routeCoords,
  onSelectDrop,
  className = "h-64 w-full",
}: FreeMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const staticLayerRef = useRef<L.LayerGroup | null>(null);
  const riderMarkerRef = useRef<L.Marker | null>(null);
  const riderVehicleRef = useRef<VehicleType | undefined>(undefined);
  const onSelectDropRef = useRef(onSelectDrop);

  useEffect(() => {
    onSelectDropRef.current = onSelectDrop;
  }, [onSelectDrop]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter: [number, number] = pickup
      ? [pickup.lat, pickup.lng]
      : [28.6139, 77.209];

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: 13,
      zoomControl: true,
      scrollWheelZoom: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    map.on("click", (e: L.LeafletMouseEvent) => {
      if (onSelectDropRef.current) {
        onSelectDropRef.current(e.latlng.lat, e.latlng.lng);
      }
    });

    const staticGroup = L.layerGroup().addTo(map);

    mapRef.current = map;
    staticLayerRef.current = staticGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      staticLayerRef.current = null;
      riderMarkerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update Pickup, Drop, and Route polyline (triggers fitBounds only when route endpoints change)
  useEffect(() => {
    const map = mapRef.current;
    const group = staticLayerRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const boundsPoints: [number, number][] = [];

    if (pickup) {
      const marker = L.marker([pickup.lat, pickup.lng], {
        icon: createPinIcon("#10b981", "P", true),
      });
      if (pickup.label) marker.bindPopup(`<b>Pickup</b><br/>${pickup.label}`);
      marker.addTo(group);
      boundsPoints.push([pickup.lat, pickup.lng]);
    }

    if (drop) {
      const marker = L.marker([drop.lat, drop.lng], {
        icon: createPinIcon("#ef4444", "D", false),
      });
      if (drop.label) marker.bindPopup(`<b>Drop</b><br/>${drop.label}`);
      marker.addTo(group);
      boundsPoints.push([drop.lat, drop.lng]);
    }

    if (pickup && drop) {
      const lineCoords: [number, number][] =
        routeCoords && routeCoords.length > 1
          ? routeCoords
          : [
              [pickup.lat, pickup.lng],
              [drop.lat, drop.lng],
            ];

      L.polyline(lineCoords, {
        color: "#10b981",
        weight: 4,
        opacity: 0.9,
        dashArray: "8, 8",
      }).addTo(group);

      if (routeCoords && routeCoords.length > 1) {
        boundsPoints.push(...routeCoords);
      }
    }

    if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 15, { animate: true });
    } else if (boundsPoints.length > 1) {
      const bounds = L.latLngBounds(boundsPoints);
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
    }
  }, [pickup, drop, routeCoords]);

  // Smoothly update Live Rider marker without resetting map zoom/bounds
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!rider) {
      if (riderMarkerRef.current) {
        riderMarkerRef.current.remove();
        riderMarkerRef.current = null;
        riderVehicleRef.current = undefined;
      }
      return;
    }

    if (
      riderMarkerRef.current &&
      riderVehicleRef.current === rider.vehicleType
    ) {
      riderMarkerRef.current.setLatLng([rider.lat, rider.lng]);
      if (rider.label) {
        riderMarkerRef.current.setPopupContent(`<b>Owner</b><br/>${rider.label}`);
      }
    } else {
      if (riderMarkerRef.current) {
        riderMarkerRef.current.remove();
      }
      const marker = L.marker([rider.lat, rider.lng], {
        icon: createRiderVehicleIcon(rider.vehicleType ?? "bike"),
      });
      if (rider.label) marker.bindPopup(`<b>Owner</b><br/>${rider.label}`);
      marker.addTo(map);
      riderMarkerRef.current = marker;
      riderVehicleRef.current = rider.vehicleType;
    }
  }, [rider]);

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-emerald-500/20 bg-slate-900 ${
        onSelectDrop ? "cursor-crosshair" : ""
      } ${className}`}
    >
      <div ref={containerRef} className="z-0 h-full w-full" />
      <div className="pointer-events-none absolute bottom-2 left-2 z-[400] flex items-center gap-2 rounded-full border border-white/10 bg-slate-950/85 px-2.5 py-1 text-[10px] font-medium text-slate-300 backdrop-blur">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          Pickup
        </span>
        {drop && (
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-red-500" />
            Drop
          </span>
        )}
        {rider && (
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Owner
          </span>
        )}
      </div>
    </div>
  );
}
