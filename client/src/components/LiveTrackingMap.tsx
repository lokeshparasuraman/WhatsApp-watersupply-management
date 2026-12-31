import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Navigation, Radio, Smartphone, Truck } from 'lucide-react';
import { ensureRealtimeStarted, getRealtimeConnection } from '../realtime';

export interface LiveLocationTelemetry {
  lat: number;
  lng: number;
  source: string;
  speed_kmh: number | null;
  heading: number | null;
  updated_at: string;
  distance_km: number | null;
  eta_mins: number | null;
}

interface LiveTrackingMapProps {
  orderCode: string;
  partnerName: string | null;
  partnerVehicle: string | null;
  destLat: number | null;
  destLng: number | null;
  initialLocation: LiveLocationTelemetry;
}

function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const h = s1 * s1 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * s2 * s2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function formatAgo(iso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 1000));
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

export function LiveTrackingMap({
  orderCode,
  partnerName,
  partnerVehicle,
  destLat,
  destLng,
  initialLocation,
}: LiveTrackingMapProps) {
  const [loc, setLoc] = useState<LiveLocationTelemetry>(initialLocation);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const vehicleMarkerRef = useRef<L.Marker | null>(null);
  const destMarkerRef = useRef<L.Marker | null>(null);
  const lineRef = useRef<L.Polyline | null>(null);

  useEffect(() => {
    setLoc(initialLocation);
  }, [initialLocation]);

  // Tick every 5s so "Updated Xs ago" stays fresh
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  // Subscribe to real-time SignalR GPS updates for this order
  useEffect(() => {
    const conn = getRealtimeConnection();
    const normCode = orderCode.trim().toUpperCase();

    const onLoc = (payload: {
      orderCode?: string;
      lat: number;
      lng: number;
      source?: string;
      speedKmh?: number | null;
      heading?: number | null;
      updatedAt?: string;
    }) => {
      if (payload.orderCode && payload.orderCode.toUpperCase() !== normCode) return;
      const dist =
        destLat != null && destLng != null
          ? Math.round(haversineKm(payload.lat, payload.lng, destLat, destLng) * 100) / 100
          : null;
      const speed = payload.speedKmh != null && payload.speedKmh > 5 ? payload.speedKmh : 24;
      const eta = dist != null ? Math.max(2, Math.ceil((dist / speed) * 60)) : null;

      setLoc({
        lat: payload.lat,
        lng: payload.lng,
        source: payload.source || 'partner_gps',
        speed_kmh: payload.speedKmh ?? null,
        heading: payload.heading ?? null,
        updated_at: payload.updatedAt || new Date().toISOString(),
        distance_km: dist,
        eta_mins: eta,
      });
    };

    conn.on('LocationUpdated', onLoc);
    void ensureRealtimeStarted().then(() => {
      void conn.invoke('JoinTrackChannel', normCode).catch(() => {});
    });

    return () => {
      conn.off('LocationUpdated', onLoc);
      void conn.invoke('LeaveTrackChannel', normCode).catch(() => {});
    };
  }, [orderCode, destLat, destLng]);

  const isVehicleGps = loc.source === 'vehicle_gps';

  const vehicleIcon = useMemo(
    () =>
      L.divIcon({
        className: 'live-gps-pin-wrap',
        html: `<div style="
          width:36px;height:36px;border-radius:50%;
          background:${isVehicleGps ? '#0ea5e9' : '#10b981'};
          border:3px solid #fff;
          box-shadow:0 4px 14px rgba(0,0,0,0.35);
          display:flex;align-items:center;justify-content:center;
          color:#fff;font-size:16px;
        ">${isVehicleGps ? '🚚' : '🛵'}</div>`,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      }),
    [isVehicleGps]
  );

  const destIcon = useMemo(
    () =>
      L.divIcon({
        className: 'live-dest-pin-wrap',
        html: `<div style="
          width:30px;height:30px;border-radius:50%;
          background:#e11d48;
          border:3px solid #fff;
          box-shadow:0 3px 10px rgba(0,0,0,0.3);
          display:flex;align-items:center;justify-content:center;
          color:#fff;font-size:13px;
        ">🏠</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      }),
    []
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [loc.lat, loc.lng],
      zoom: 14,
      zoomControl: true,
      attributionControl: false,
    });

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const tileUrl = isDark
      ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
      : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png';
    L.tileLayer(tileUrl, { maxZoom: 19 }).addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      vehicleMarkerRef.current = null;
      destMarkerRef.current = null;
      lineRef.current = null;
    };
  }, []);

  // Update markers and route line when coordinates change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!vehicleMarkerRef.current) {
      vehicleMarkerRef.current = L.marker([loc.lat, loc.lng], { icon: vehicleIcon }).addTo(map);
    } else {
      vehicleMarkerRef.current.setLatLng([loc.lat, loc.lng]);
      vehicleMarkerRef.current.setIcon(vehicleIcon);
    }
    vehicleMarkerRef.current.bindTooltip(
      `${isVehicleGps ? 'Vehicle GPS' : 'Partner GPS'}${partnerName ? ` · ${partnerName}` : ''}`,
      { direction: 'top', offset: [0, -16] }
    );

    if (destLat != null && destLng != null) {
      if (!destMarkerRef.current) {
        destMarkerRef.current = L.marker([destLat, destLng], { icon: destIcon }).addTo(map);
      } else {
        destMarkerRef.current.setLatLng([destLat, destLng]);
      }

      const latLngs: L.LatLngExpression[] = [
        [loc.lat, loc.lng],
        [destLat, destLng],
      ];
      if (!lineRef.current) {
        lineRef.current = L.polyline(latLngs, {
          color: isVehicleGps ? '#0ea5e9' : '#10b981',
          weight: 3,
          dashArray: '8, 8',
          opacity: 0.85,
        }).addTo(map);
        map.fitBounds(L.latLngBounds(latLngs), { padding: [36, 36], maxZoom: 15 });
      } else {
        lineRef.current.setLatLngs(latLngs);
      }
    } else {
      map.setView([loc.lat, loc.lng], Math.max(map.getZoom(), 14));
    }
  }, [loc.lat, loc.lng, destLat, destLng, vehicleIcon, destIcon, isVehicleGps, partnerName]);

  return (
    <div style={{ marginTop: 14, borderRadius: 14, overflow: 'hidden', border: '1px solid var(--border-subtle, rgba(148,163,184,0.22))' }}>
      {/* Live telemetry bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '10px 14px',
          background: isVehicleGps ? 'rgba(14,165,233,0.08)' : 'rgba(16,185,129,0.08)',
          borderBottom: '1px solid var(--border-subtle, rgba(148,163,184,0.18))',
          fontSize: 12.5,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '3px 9px',
              borderRadius: 999,
              fontWeight: 600,
              fontSize: 11.5,
              background: isVehicleGps ? 'rgba(14,165,233,0.18)' : 'rgba(16,185,129,0.18)',
              color: isVehicleGps ? '#0284c7' : '#059669',
            }}
          >
            <Radio size={12} />
            {isVehicleGps ? <Truck size={12} /> : <Smartphone size={12} />}
            {isVehicleGps ? 'Vehicle GPS Live' : 'Partner GPS Live'}
          </span>
          {partnerVehicle && (
            <span style={{ color: 'var(--text-secondary)' }}>{partnerVehicle}</span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, color: 'var(--text-secondary)', fontSize: 12 }}>
          {loc.distance_km != null && (
            <span>
              <Navigation size={11} style={{ verticalAlign: -1, marginRight: 3 }} />
              <strong>{loc.distance_km} km</strong> away
            </span>
          )}
          {loc.eta_mins != null && (
            <span style={{ color: 'var(--accent-blue)', fontWeight: 600 }}>
              ~{loc.eta_mins} min
            </span>
          )}
          {loc.speed_kmh != null && loc.speed_kmh > 1 && (
            <span>{Math.round(loc.speed_kmh)} km/h</span>
          )}
          <span>Updated {formatAgo(loc.updated_at, nowMs)}</span>
        </div>
      </div>

      {/* Live Map */}
      <div ref={containerRef} style={{ width: '100%', height: 220 }} />
    </div>
  );
}
