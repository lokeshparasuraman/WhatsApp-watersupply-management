import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  CheckCircle2,
  Crosshair,
  LocateFixed,
  MapPin,
  Maximize2,
  MessageCircle,
  Navigation,
  Phone,
  Route,
  Sparkles,
} from 'lucide-react';
import { api } from '../api';
import { STATUS_LABELS, type Order } from '../types';

interface LatLng {
  lat: number;
  lng: number;
  label: string;
  source: 'gps' | 'depot' | 'stop';
}

interface OrderedStop {
  order: Order;
  stepNumber: number;
  legKm: number | null;
  totalKm: number | null;
  isNext: boolean;
  isDone: boolean;
  hasCoords: boolean;
  navFromPrevUrl: string;
}

interface RouteMapViewProps {
  orders: Order[];
  onSelectOrder: (order: Order) => void;
  onNotify: (msg: string) => void;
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

function pointQuery(order: Order): string {
  return order.lat != null && order.lng != null
    ? `${order.lat},${order.lng}`
    : `${order.address}, ${order.area_name}, ${order.pincode}`;
}

function getWhatsAppUrl(order: Order): string {
  const digits = (order.contact_phone || '').replace(/\D/g, '');
  const phone = digits.length === 10 ? `91${digits}` : digits;
  const msg = encodeURIComponent(
    `Hello ${order.customer_name}, your Waters delivery (${order.order_code}: ${order.can_count} × ${order.can_size}) is on the way.`
  );
  return `https://wa.me/${phone}?text=${msg}`;
}

function computeRouteDistance(stops: Order[], start: { lat: number; lng: number } | null): number {
  const geo = stops.filter((o) => o.lat != null && o.lng != null);
  if (geo.length === 0) return 0;
  let total = 0;
  let prevLat = start ? start.lat : (geo[0].lat as number);
  let prevLng = start ? start.lng : (geo[0].lng as number);
  for (let i = start ? 0 : 1; i < geo.length; i++) {
    const curLat = geo[i].lat as number;
    const curLng = geo[i].lng as number;
    total += haversineKm(prevLat, prevLng, curLat, curLng);
    prevLat = curLat;
    prevLng = curLng;
  }
  return total;
}

/**
 * Distance optimizer from start point through all active stops to the end order:
 * 1) Builds an initial tour using Nearest-Neighbor from the starting coordinate.
 * 2) Runs 2-Opt local search to reverse crossed sub-segments and shorten total distance.
 */
function optimizeRouteTwoOpt(stops: Order[], start: { lat: number; lng: number } | null): Order[] {
  const withCoords = stops.filter((o) => o.lat != null && o.lng != null);
  const withoutCoords = stops.filter((o) => o.lat == null || o.lng == null);
  if (withCoords.length <= 2) return [...withCoords, ...withoutCoords];

  // Step 1: Nearest-Neighbor seed
  const remaining = [...withCoords];
  const tour: Order[] = [];
  let curLat = start ? start.lat : (remaining[0].lat as number);
  let curLng = start ? start.lng : (remaining[0].lng as number);

  if (!start) {
    const [first] = remaining.splice(0, 1);
    tour.push(first);
  }

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = haversineKm(curLat, curLng, remaining[i].lat as number, remaining[i].lng as number);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    tour.push(picked);
    curLat = picked.lat as number;
    curLng = picked.lng as number;
  }

  // Step 2: 2-Opt untangling (open path from start -> stop 1 -> ... -> end stop)
  let improved = true;
  let guard = 0;
  let bestDistance = computeRouteDistance(tour, start);
  const minSwapIndex = start ? 0 : 1;

  while (improved && guard < 40) {
    improved = false;
    guard++;
    for (let i = minSwapIndex; i < tour.length - 1; i++) {
      for (let k = i + 1; k < tour.length; k++) {
        const candidate = [
          ...tour.slice(0, i),
          ...tour.slice(i, k + 1).reverse(),
          ...tour.slice(k + 1),
        ];
        const candidateDistance = computeRouteDistance(candidate, start);
        if (candidateDistance + 0.01 < bestDistance) {
          tour.splice(0, tour.length, ...candidate);
          bestDistance = candidateDistance;
          improved = true;
        }
      }
    }
  }

  return [...tour, ...withoutCoords];
}

export function RouteMapView({ orders, onSelectOrder, onNotify }: RouteMapViewProps) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markerRefs = useRef<Map<number, L.Marker>>(new Map());
  const boundsPointsRef = useRef<L.LatLngExpression[]>([]);
  const stopRowRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const [sortMode, setSortMode] = useState<'nearest' | 'assigned'>('nearest');
  const [liveGps, setLiveGps] = useState<LatLng | null>(null);
  const [depotPoint, setDepotPoint] = useState<LatLng | null>(null);
  const [locating, setLocating] = useState(false);

  // Load depot starting point from backend as fallback when GPS isn't enabled yet
  useEffect(() => {
    let cancelled = false;
    api
      .getDepotSettings()
      .then((res) => {
        if (cancelled) return;
        const d = res.depot;
        if (d && Number.isFinite(d.lat) && Number.isFinite(d.lng)) {
          setDepotPoint({
            lat: d.lat,
            lng: d.lng,
            label: d.name || 'Depot Start Point',
            source: 'depot',
          });
        }
      })
      .catch(() => {
        // Silent fallback to first stop with coordinates
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeStops = useMemo(
    () => orders.filter((o) => o.status !== 'delivered' && o.status !== 'failed' && o.status !== 'cancelled'),
    [orders]
  );

  const completedStops = useMemo(() => orders.filter((o) => o.status === 'delivered'), [orders]);

  const startPoint = useMemo<LatLng | null>(() => {
    if (liveGps) return liveGps;
    if (depotPoint) return depotPoint;
    const firstGeo = activeStops.find((o) => o.lat != null && o.lng != null);
    if (firstGeo) {
      return {
        lat: firstGeo.lat as number,
        lng: firstGeo.lng as number,
        label: `Stop 1 · ${firstGeo.area_name}`,
        source: 'stop',
      };
    }
    return null;
  }, [liveGps, depotPoint, activeStops]);

  const orderedRoute = useMemo<OrderedStop[]>(() => {
    const seqBase = [...activeStops].sort(
      (a, b) => (a.route_sequence ?? 9999) - (b.route_sequence ?? 9999) || a.id - b.id
    );
    const activeOrdered =
      sortMode === 'nearest' ? optimizeRouteTwoOpt(activeStops, startPoint) : seqBase;

    const allInOrder = [...activeOrdered, ...completedStops];
    let prevLat = startPoint?.lat ?? null;
    let prevLng = startPoint?.lng ?? null;
    let prevQuery = startPoint ? `${startPoint.lat},${startPoint.lng}` : null;
    let cumKm = 0;

    return allInOrder.map((order, idx) => {
      const isDone = order.status === 'delivered';
      const hasCoords = order.lat != null && order.lng != null;
      let legKm: number | null = null;
      let totalKm: number | null = null;

      if (!isDone && hasCoords && prevLat != null && prevLng != null) {
        legKm = haversineKm(prevLat, prevLng, order.lat as number, order.lng as number);
        cumKm += legKm;
        totalKm = cumKm;
        prevLat = order.lat as number;
        prevLng = order.lng as number;
      }

      const dest = encodeURIComponent(pointQuery(order));
      const originParam = prevQuery ? `&origin=${encodeURIComponent(prevQuery)}` : '';
      const navFromPrevUrl = `https://www.google.com/maps/dir/?api=1${originParam}&destination=${dest}&travelmode=driving`;

      if (!isDone) {
        prevQuery = pointQuery(order);
      }

      return {
        order,
        stepNumber: idx + 1,
        legKm: legKm != null ? Number(legKm.toFixed(1)) : null,
        totalKm: totalKm != null ? Number(totalKm.toFixed(1)) : null,
        isNext: idx === 0 && !isDone,
        isDone,
        hasCoords,
        navFromPrevUrl,
      };
    });
  }, [activeStops, completedStops, sortMode, startPoint]);

  const routeMetrics = useMemo(() => {
    const activeEntries = orderedRoute.filter((s) => !s.isDone);
    const lastWithTotal = [...activeEntries].reverse().find((s) => s.totalKm != null);
    const totalKm = lastWithTotal?.totalKm ?? 0;
    const assignedBase = [...activeStops].sort(
      (a, b) => (a.route_sequence ?? 9999) - (b.route_sequence ?? 9999) || a.id - b.id
    );
    const baselineKm = computeRouteDistance(assignedBase, startPoint);
    const savedKm =
      sortMode === 'nearest' && baselineKm > totalKm + 0.1
        ? Number((baselineKm - totalKm).toFixed(1))
        : 0;
    // Average city speed ~22 km/h + ~4 min stop handling per delivery
    const estMins =
      activeEntries.length > 0 ? Math.max(5, Math.round((totalKm / 22) * 60 + activeEntries.length * 4)) : 0;
    return {
      remaining: activeEntries.length,
      completed: completedStops.length,
      totalKm: Number(totalKm.toFixed(1)),
      savedKm,
      estMins,
    };
  }, [orderedRoute, activeStops, startPoint, sortMode, completedStops.length]);

  const multiStopGoogleUrl = useMemo(() => {
    const active = orderedRoute.filter((s) => !s.isDone).map((s) => s.order);
    if (active.length === 0) return null;
    const origin = startPoint
      ? encodeURIComponent(`${startPoint.lat},${startPoint.lng}`)
      : encodeURIComponent(pointQuery(active[0]));
    const dest = encodeURIComponent(pointQuery(active[active.length - 1]));
    const middle = startPoint ? active.slice(0, -1) : active.slice(1, -1);
    const waypoints = middle
      .slice(0, 8)
      .map((o) => encodeURIComponent(pointQuery(o)))
      .join('|');
    return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${dest}${
      waypoints ? `&waypoints=${waypoints}` : ''
    }&travelmode=driving`;
  }, [orderedRoute, startPoint]);

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      onNotify('Location is not supported by this browser.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLiveGps({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'Your Live Location',
          source: 'gps',
        });
        setSortMode('nearest');
        setLocating(false);
        onNotify('Live location updated — route reordered from your position.');
      },
      (err) => {
        setLocating(false);
        onNotify(
          err.code === 1
            ? 'Location permission denied. Using depot starting point.'
            : 'Could not get GPS location. Try again outdoors.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  };

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const map = L.map(mapElRef.current, {
      zoomControl: true,
      attributionControl: true,
      scrollWheelZoom: true,
    }).setView([12.9716, 77.5946], 12);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Re-draw markers and route polyline whenever route or startPoint changes
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    markerRefs.current.clear();
    const boundsPoints: L.LatLngExpression[] = [];
    const activeLinePoints: L.LatLngExpression[] = [];

    if (startPoint) {
      const startLatLng: L.LatLngExpression = [startPoint.lat, startPoint.lng];
      boundsPoints.push(startLatLng);
      activeLinePoints.push(startLatLng);

      const startIcon = L.divIcon({
        className: 'route-map-marker-wrap',
        html: `<div class="route-map-pin start">${startPoint.source === 'gps' ? 'YOU' : 'START'}</div>`,
        iconSize: [52, 28],
        iconAnchor: [26, 14],
      });
      L.marker(startLatLng, { icon: startIcon })
        .bindPopup(`<strong>${startPoint.label}</strong><br/>Starting point for this route`)
        .addTo(group);
    }

    const activeGeoEntries = orderedRoute.filter((e) => !e.isDone && e.hasCoords);
    const lastActiveOrderId =
      activeGeoEntries.length >= 2 ? activeGeoEntries[activeGeoEntries.length - 1].order.id : null;

    orderedRoute.forEach((entry) => {
      const { order, stepNumber, legKm, isNext, isDone, hasCoords } = entry;
      if (!hasCoords) return;

      const latLng: L.LatLngExpression = [order.lat as number, order.lng as number];
      boundsPoints.push(latLng);
      if (!isDone) activeLinePoints.push(latLng);

      const isEnd = order.id === lastActiveOrderId;
      const pinClass = isDone ? 'done' : isNext ? 'next' : isEnd ? 'end' : 'pending';
      const pinLabel = isDone ? '✓' : isEnd ? `${stepNumber}·E` : `${stepNumber}`;
      const icon = L.divIcon({
        className: 'route-map-marker-wrap',
        html: `<div class="route-map-pin ${pinClass}">${pinLabel}</div>`,
        iconSize: [isEnd ? 40 : 32, 32],
        iconAnchor: [isEnd ? 20 : 16, 16],
      });

      const popupHtml = `
        <div style="min-width:170px;font-family:Inter,sans-serif;line-height:1.35">
          <div style="font-weight:700;font-size:13px">${isDone ? 'Delivered' : isEnd ? `Final Stop #${stepNumber}` : `Stop #${stepNumber}`} · ${order.order_code}</div>
          <div style="font-size:12.5px;margin-top:2px">${order.customer_name}</div>
          <div style="font-size:11.5px;color:#555;margin-top:2px">${order.area_name} · ${order.can_count} × ${order.can_size}</div>
          ${legKm != null ? `<div style="font-size:11.5px;color:#0071e3;font-weight:600;margin-top:3px">+${legKm} km from previous stop</div>` : ''}
          <div style="font-size:11.5px;font-weight:600;margin-top:3px;color:${order.payment_status === 'paid' ? '#16a34a' : '#d97706'}">
            ₹${order.total_amount || 0} · ${order.payment_status === 'paid' ? 'PAID' : 'COLLECT COD'}
          </div>
        </div>
      `;

      const marker = L.marker(latLng, { icon }).bindPopup(popupHtml);
      marker.on('click', () => {
        // Keep map interactive without stealing focus; popup opens automatically
      });
      markerRefs.current.set(order.id, marker);
      marker.addTo(group);
    });

    boundsPointsRef.current = boundsPoints;

    if (activeLinePoints.length >= 2) {
      L.polyline(activeLinePoints, {
        color: '#0071e3',
        weight: 4,
        opacity: 0.86,
        dashArray: '8 7',
      }).addTo(group);
    }

    if (boundsPoints.length >= 2) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [42, 42], maxZoom: 15 });
    } else if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 14);
    }

    // Ensure proper layout after tab switch
    setTimeout(() => map.invalidateSize(), 120);
  }, [orderedRoute, startPoint]);

  const nextStop = orderedRoute.find((s) => s.isNext) ?? null;

  const focusCurrentOrder = () => {
    const map = mapRef.current;
    if (!nextStop) {
      onNotify('All assigned orders are already delivered.');
      return;
    }
    const rowEl = stopRowRefs.current.get(nextStop.order.id);
    if (rowEl) {
      rowEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    if (map && nextStop.hasCoords) {
      map.flyTo([nextStop.order.lat as number, nextStop.order.lng as number], 15, { duration: 0.6 });
      const marker = markerRefs.current.get(nextStop.order.id);
      if (marker) {
        setTimeout(() => marker.openPopup(), 350);
      }
    } else {
      onNotify(`Current order: ${nextStop.order.order_code} (${nextStop.order.customer_name})`);
    }
  };

  const focusFullRoute = () => {
    const map = mapRef.current;
    const pts = boundsPointsRef.current;
    if (!map || pts.length === 0) return;
    if (pts.length >= 2) {
      map.fitBounds(L.latLngBounds(pts), { padding: [42, 42], maxZoom: 15 });
    } else {
      map.setView(pts[0], 14);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Top Route Controls */}
      <div className="glass-panel route-map-toolbar">
        <div className="route-map-metrics">
          <div className="route-metric-chip">
            <span className="label">Remaining</span>
            <strong>{routeMetrics.remaining} stops</strong>
          </div>
          <div className="route-metric-chip">
            <span className="label">Total Distance</span>
            <strong>{routeMetrics.totalKm} km</strong>
          </div>
          <div className="route-metric-chip">
            <span className="label">Est. Time</span>
            <strong>{routeMetrics.estMins} min</strong>
          </div>
          {routeMetrics.savedKm > 0 && (
            <div className="route-metric-chip" style={{ borderColor: 'rgba(22, 163, 74, 0.35)', color: 'var(--accent-mint)' }}>
              <strong>Saved {routeMetrics.savedKm} km</strong>
            </div>
          )}
        </div>

        <div className="route-map-actions">
          <button
            type="button"
            className="btn btn-glass btn-sm"
            disabled={locating}
            onClick={handleUseMyLocation}
          >
            <LocateFixed size={14} color={liveGps ? 'var(--accent-mint)' : 'var(--accent-blue)'} />
            {locating ? 'Locating...' : liveGps ? 'GPS Active' : 'Use My Location'}
          </button>

          <button
            type="button"
            className="btn btn-glass btn-sm"
            disabled={!nextStop}
            onClick={focusCurrentOrder}
            title="Jump back to the current non-delivered order on the map"
          >
            <Crosshair size={14} color="var(--accent-blue)" />
            Current Order
          </button>

          <button
            type="button"
            className={`btn btn-sm ${sortMode === 'nearest' ? 'btn-soft-blue' : 'btn-glass'}`}
            onClick={() => setSortMode((m) => (m === 'nearest' ? 'assigned' : 'nearest'))}
          >
            <Sparkles size={14} />
            {sortMode === 'nearest' ? 'Nearest Order' : 'Assigned Order'}
          </button>

          {multiStopGoogleUrl && (
            <a
              href={multiStopGoogleUrl}
              target="_blank"
              rel="noreferrer"
              className="btn btn-primary btn-sm"
              style={{ textDecoration: 'none' }}
            >
              <Route size={14} />
              Start Multi-Stop GPS
            </a>
          )}
        </div>
      </div>

      {/* Main Layout: Interactive Map + Step-by-Step Stop List */}
      <div className="route-map-layout">
        <div className="glass-panel route-map-card">
          <div ref={mapElRef} className="route-map-canvas" />
          <div className="route-map-legend">
            <span>
              <i className="route-legend-dot start" /> Start ({startPoint?.source === 'gps' ? 'Live GPS' : startPoint?.label || 'Depot'})
            </span>
            <span>
              <i className="route-legend-dot next" /> Next Stop
            </span>
            <span>
              <i className="route-legend-dot pending" /> Upcoming
            </span>
            <span>
              <i className="route-legend-dot end" /> Final Stop
            </span>
            <span>
              <i className="route-legend-dot done" /> Delivered
            </span>
            <button
              type="button"
              className="btn btn-glass btn-sm"
              style={{ marginLeft: 'auto', padding: '4px 10px', fontSize: 11.5 }}
              onClick={focusFullRoute}
            >
              <Maximize2 size={12} />
              Fit All
            </button>
          </div>
        </div>

        {/* Ordered Route Timeline */}
        <div className="route-timeline-col">
          {nextStop && (
            <div className="glass-card route-next-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span className="pill pill-in_transit">Next Stop #{nextStop.stepNumber}</span>
                {nextStop.legKm != null && (
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-blue)' }}>
                    {nextStop.legKm} km away
                  </span>
                )}
              </div>
              <div style={{ fontWeight: 700, fontSize: 16 }}>{nextStop.order.customer_name}</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                {nextStop.order.order_code} · {nextStop.order.can_count} × {nextStop.order.can_size} ·{' '}
                <strong style={{ color: nextStop.order.payment_status === 'paid' ? 'var(--accent-mint)' : 'var(--accent-amber)' }}>
                  ₹{nextStop.order.total_amount || 0} {nextStop.order.payment_status === 'paid' ? 'PAID' : 'COD'}
                </strong>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4 }}>
                <MapPin size={12} style={{ verticalAlign: -1, marginRight: 4 }} />
                {nextStop.order.address}, {nextStop.order.area_name} - {nextStop.order.pincode}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12 }}>
                <a
                  href={nextStop.navFromPrevUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-primary btn-sm"
                  style={{ textDecoration: 'none' }}
                >
                  <Navigation size={14} />
                  Navigate Now
                </a>
                <button
                  type="button"
                  className="btn btn-mint btn-sm"
                  onClick={() => onSelectOrder(nextStop.order)}
                >
                  <CheckCircle2 size={14} />
                  Update / Deliver
                </button>
              </div>
            </div>
          )}

          <div className="glass-panel route-stops-list">
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10 }}>
              Stop Sequence ({activeStops.length} remaining · {completedStops.length} done)
            </div>

            {orderedRoute.length === 0 ? (
              <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: 13, color: 'var(--text-secondary)' }}>
                No orders assigned yet.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {orderedRoute.map((entry) => {
                  const { order, stepNumber, legKm, totalKm, isNext, isDone, hasCoords, navFromPrevUrl } = entry;
                  return (
                    <div
                      key={order.id}
                      ref={(el) => {
                        if (el) stopRowRefs.current.set(order.id, el);
                        else stopRowRefs.current.delete(order.id);
                      }}
                      className={`route-stop-row ${isNext ? 'is-next' : ''} ${isDone ? 'is-done' : ''}`}
                      onClick={() => onSelectOrder(order)}
                    >
                      <div className={`route-stop-badge ${isDone ? 'done' : isNext ? 'next' : 'pending'}`}>
                        {isDone ? '✓' : stepNumber}
                      </div>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 700, fontSize: 13.5 }}>{order.customer_name}</span>
                          <span className={`pill pill-${order.status}`} style={{ fontSize: 10.5, padding: '2px 7px' }}>
                            {STATUS_LABELS[order.status]}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                          {order.area_name} · {order.can_count} × {order.can_size} ·{' '}
                          {legKm != null ? (
                            <strong style={{ color: 'var(--accent-blue)' }}>
                              +{legKm} km ({totalKm} km total)
                            </strong>
                          ) : !isDone && !hasCoords ? (
                            <span style={{ color: 'var(--accent-amber)' }}>Address only</span>
                          ) : (
                            <span>{order.order_code}</span>
                          )}
                        </div>
                      </div>

                      <div
                        style={{ display: 'flex', gap: 5, flexShrink: 0 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <a
                          href={`tel:${order.contact_phone}`}
                          className="btn btn-glass btn-sm"
                          style={{ padding: '6px 8px', textDecoration: 'none' }}
                          title="Call"
                        >
                          <Phone size={13} />
                        </a>
                        <a
                          href={getWhatsAppUrl(order)}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-glass btn-sm"
                          style={{ padding: '6px 8px', textDecoration: 'none', color: 'var(--accent-mint)' }}
                          title="WhatsApp"
                        >
                          <MessageCircle size={13} />
                        </a>
                        {!isDone && (
                          <a
                            href={navFromPrevUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-soft-blue btn-sm"
                            style={{ padding: '6px 8px', textDecoration: 'none' }}
                            title="Navigate to this stop"
                          >
                            <Navigation size={13} />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
