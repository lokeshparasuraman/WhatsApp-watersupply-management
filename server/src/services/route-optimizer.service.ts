import { db } from '../db/database.js';
import { haversineDistanceKm, resolveCoordinates } from '../db/geo.js';
import { sendWhatsAppMessage } from './whatsapp.service.js';

interface RouteStop {
  id: number;
  order_code: string;
  customer_name: string;
  whatsapp_number: string;
  contact_phone: string;
  address: string;
  area_name: string;
  pincode: string;
  landmark: string;
  can_size: string;
  can_count: number;
  total_amount: number;
  payment_mode: string;
  payment_status: string;
  status: string;
  lat: number;
  lng: number;
  sequence: number;
  distanceFromPrevKm: number;
  eta: string;
}

export interface AgentRoutePlan {
  agentId: number;
  agentName: string;
  vehicleInfo: string;
  hubLat: number;
  hubLng: number;
  totalStops: number;
  totalCans: number;
  optimizedKm: number;
  unoptimizedKm: number;
  kmSaved: number;
  stops: RouteStop[];
}

function formatEta(baseMinutesFromMidnight: number): string {
  const totalMins = Math.round(baseMinutesFromMidnight);
  const h24 = Math.floor(totalMins / 60) % 24;
  const m = totalMins % 60;
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ampm}`;
}

export function buildOptimizedRoutesForDate(date: string): AgentRoutePlan[] {
  const agents = db.prepare('SELECT * FROM delivery_agents WHERE active = 1 ORDER BY id ASC').all() as Array<{
    id: number;
    name: string;
    vehicle_info: string;
    hub_lat: number;
    hub_lng: number;
  }>;

  const plans: AgentRoutePlan[] = [];

  for (const agent of agents) {
    const rawOrders = db
      .prepare(
        `SELECT * FROM orders
         WHERE assigned_agent_id = ? AND preferred_date = ? AND status NOT IN ('delivered', 'cancelled', 'failed')
         ORDER BY id ASC
         LIMIT 80`
      )
      .all(agent.id, date) as Array<Record<string, unknown>>;

    if (rawOrders.length === 0) {
      plans.push({
        agentId: agent.id,
        agentName: agent.name,
        vehicleInfo: agent.vehicle_info,
        hubLat: agent.hub_lat,
        hubLng: agent.hub_lng,
        totalStops: 0,
        totalCans: 0,
        optimizedKm: 0,
        unoptimizedKm: 0,
        kmSaved: 0,
        stops: [],
      });
      continue;
    }

    const withCoords: Array<Record<string, unknown> & { lat: number; lng: number }> = rawOrders.map((o) => {
      const fallback = resolveCoordinates(String(o.area_name || ''), String(o.pincode || ''));
      return {
        ...o,
        lat: typeof o.lat === 'number' ? o.lat : fallback.lat,
        lng: typeof o.lng === 'number' ? o.lng : fallback.lng,
      };
    });

    // Compute unoptimized distance (original ID order)
    let unoptimizedKm = 0;
    let prevLat = agent.hub_lat;
    let prevLng = agent.hub_lng;
    for (const o of withCoords) {
      unoptimizedKm += haversineDistanceKm(prevLat, prevLng, o.lat, o.lng);
      prevLat = o.lat;
      prevLng = o.lng;
    }

    // Nearest-neighbor TSP optimization starting from agent hub
    const remaining = [...withCoords];
    const stops: RouteStop[] = [];
    let curLat = agent.hub_lat;
    let curLng = agent.hub_lng;
    let optimizedKm = 0;
    let clockMinutes = 9 * 60; // Route departs 09:00 AM

    while (remaining.length > 0) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const d = haversineDistanceKm(curLat, curLng, remaining[i].lat, remaining[i].lng);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      const next = remaining.splice(bestIdx, 1)[0];
      const legKm = Number(bestDist.toFixed(2));
      optimizedKm += legKm;

      // Avg city speed 22 km/h + 6 min per stop unloading
      clockMinutes += (legKm / 22) * 60 + 6;
      const eta = formatEta(clockMinutes);

      stops.push({
        id: Number(next.id),
        order_code: String(next.order_code),
        customer_name: String(next.customer_name),
        whatsapp_number: String(next.whatsapp_number),
        contact_phone: String(next.contact_phone),
        address: String(next.address),
        area_name: String(next.area_name),
        pincode: String(next.pincode),
        landmark: String(next.landmark || ''),
        can_size: String(next.can_size),
        can_count: Number(next.can_count),
        total_amount: Number(next.total_amount || 0),
        payment_mode: String(next.payment_mode || 'cod'),
        payment_status: String(next.payment_status || 'pending'),
        status: String(next.status),
        lat: next.lat,
        lng: next.lng,
        sequence: stops.length + 1,
        distanceFromPrevKm: legKm,
        eta,
      });

      curLat = next.lat;
      curLng = next.lng;
    }

    const optRounded = Number(optimizedKm.toFixed(2));
    const unoptRounded = Number(unoptimizedKm.toFixed(2));

    plans.push({
      agentId: agent.id,
      agentName: agent.name,
      vehicleInfo: agent.vehicle_info,
      hubLat: agent.hub_lat,
      hubLng: agent.hub_lng,
      totalStops: stops.length,
      totalCans: stops.reduce((s, x) => s + x.can_count, 0),
      optimizedKm: optRounded,
      unoptimizedKm: unoptRounded,
      kmSaved: Number(Math.max(0, unoptRounded - optRounded).toFixed(2)),
      stops,
    });
  }

  return plans;
}

export async function publishOptimizedRoutes(
  date: string,
  notifyWhatsApp: boolean
): Promise<{ routes: AgentRoutePlan[]; updatedStops: number; notifiedCount: number }> {
  const routes = buildOptimizedRoutesForDate(date);
  const updateStmt = db.prepare(
    `UPDATE orders SET route_sequence = ?, eta_time = ?, updated_at = ? WHERE id = ?`
  );
  const now = new Date().toISOString();

  let updatedStops = 0;
  db.exec('BEGIN');
  for (const r of routes) {
    for (const s of r.stops) {
      updateStmt.run(s.sequence, s.eta, now, s.id);
      updatedStops++;
    }
  }
  db.exec('COMMIT');

  let notifiedCount = 0;
  if (notifyWhatsApp) {
    for (const r of routes) {
      for (const s of r.stops) {
        await sendWhatsAppMessage({
          to: s.whatsapp_number,
          body:
            `Route Scheduled — ${s.order_code}\n` +
            `Hi ${s.customer_name}, Shakthi Waters delivery partner ${r.agentName} is scheduled for Stop #${s.sequence}.\n` +
            `Estimated Arrival (ETA): ${s.eta}\n` +
            `Items: ${s.can_count} × ${s.can_size}`,
          messageType: 'status_update',
          orderCode: s.order_code,
        });
        notifiedCount++;
      }
    }
  }

  return { routes, updatedStops, notifiedCount };
}
