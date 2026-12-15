import { db } from '../db/database.js';
import { haversineDistanceKm, resolveCoordinates } from '../db/geo.js';

export type AssignmentMethod = 'manual' | 'distance' | 'pincode' | 'area';

interface AgentRow {
  id: number;
  name: string;
  phone: string;
  areas: string;
  pincodes: string;
  hub_lat: number;
  hub_lng: number;
  active: number;
  vehicle_info: string;
  active_load: number;
}

interface OrderRow {
  id: number;
  order_code: string;
  area_name: string;
  pincode: string;
  lat: number | null;
  lng: number | null;
  preferred_date: string;
}

function getActiveAgentsWithLoad(targetDate: string): Array<
  AgentRow & { parsedAreas: string[]; parsedPincodes: string[] }
> {
  const rows = db
    .prepare(
      `SELECT a.*,
        (SELECT COUNT(*) FROM orders o
         WHERE o.assigned_agent_id = a.id
           AND o.preferred_date = ?
           AND o.status != 'delivered') AS active_load
       FROM delivery_agents a
       WHERE a.active = 1`
    )
    .all(targetDate) as unknown as AgentRow[];

  return rows.map((r) => ({
    ...r,
    parsedAreas: JSON.parse(r.areas || '[]') as string[],
    parsedPincodes: JSON.parse(r.pincodes || '[]') as string[],
  }));
}

export function selectAgentForOrder(
  order: OrderRow,
  method: AssignmentMethod,
  manualAgentId?: number
): { agentId: number; agentName: string; reason: string } | null {
  const agents = getActiveAgentsWithLoad(order.preferred_date);
  if (agents.length === 0) return null;

  if (method === 'manual') {
    const found = agents.find((a) => a.id === manualAgentId);
    if (!found) return null;
    return {
      agentId: found.id,
      agentName: found.name,
      reason: `Manually assigned to ${found.name}`,
    };
  }

  if (method === 'pincode') {
    const pin = order.pincode.trim();
    const matches = agents
      .filter((a) => a.parsedPincodes.includes(pin))
      .sort((a, b) => a.active_load - b.active_load);

    if (matches.length > 0) {
      const pick = matches[0];
      return {
        agentId: pick.id,
        agentName: pick.name,
        reason: `Matched pincode ${pin} (active load: ${pick.active_load})`,
      };
    }
    // Fallback to nearest distance if no exact pincode match
    const fallback = selectAgentForOrder(order, 'distance');
    return fallback
      ? { ...fallback, reason: `No exact pincode ${pin} agent; fallback -> ${fallback.reason}` }
      : null;
  }

  if (method === 'area') {
    const areaLower = order.area_name.trim().toLowerCase();
    const matches = agents
      .filter((a) =>
        a.parsedAreas.some(
          (ar) => ar.toLowerCase() === areaLower || ar.toLowerCase().includes(areaLower) || areaLower.includes(ar.toLowerCase())
        )
      )
      .sort((a, b) => a.active_load - b.active_load);

    if (matches.length > 0) {
      const pick = matches[0];
      return {
        agentId: pick.id,
        agentName: pick.name,
        reason: `Matched area "${order.area_name}" (active load: ${pick.active_load})`,
      };
    }
    const fallback = selectAgentForOrder(order, 'distance');
    return fallback
      ? { ...fallback, reason: `No exact area "${order.area_name}" agent; fallback -> ${fallback.reason}` }
      : null;
  }

  // Distance-based assignment using Haversine formula
  const coords =
    order.lat != null && order.lng != null
      ? { lat: order.lat, lng: order.lng }
      : resolveCoordinates(order.area_name, order.pincode);

  const ranked = agents
    .map((a) => ({
      agent: a,
      distanceKm: haversineDistanceKm(coords.lat, coords.lng, a.hub_lat, a.hub_lng),
    }))
    .sort((x, y) => x.distanceKm - y.distanceKm || x.agent.active_load - y.agent.active_load);

  const best = ranked[0];
  return {
    agentId: best.agent.id,
    agentName: best.agent.name,
    reason: `Nearest agent (${best.distanceKm} km from hub, active load: ${best.agent.active_load})`,
  };
}

export function assignOrder(
  orderId: number,
  method: AssignmentMethod,
  manualAgentId?: number
): { orderId: number; agentId: number; agentName: string; method: AssignmentMethod; reason: string } | null {
  const order = db
    .prepare('SELECT id, order_code, area_name, pincode, lat, lng, preferred_date FROM orders WHERE id = ?')
    .get(orderId) as OrderRow | undefined;

  if (!order) return null;

  const picked = selectAgentForOrder(order, method, manualAgentId);
  if (!picked) return null;

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE orders
     SET assigned_agent_id = ?, assignment_method = ?, updated_at = ?
     WHERE id = ?`
  ).run(picked.agentId, method, now, orderId);

  return {
    orderId,
    agentId: picked.agentId,
    agentName: picked.agentName,
    method,
    reason: picked.reason,
  };
}

export function bulkAutoAssignUnassigned(
  method: Exclude<AssignmentMethod, 'manual'>,
  limit = 500
): { assignedCount: number; method: AssignmentMethod } {
  const unassigned = db
    .prepare(
      `SELECT id, order_code, area_name, pincode, lat, lng, preferred_date
       FROM orders
       WHERE assigned_agent_id IS NULL AND status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery')
       ORDER BY preferred_date ASC, id ASC
       LIMIT ?`
    )
    .all(limit) as unknown as OrderRow[];

  if (unassigned.length === 0) {
    return { assignedCount: 0, method };
  }

  const now = new Date().toISOString();
  const updateStmt = db.prepare(
    `UPDATE orders SET assigned_agent_id = ?, assignment_method = ?, updated_at = ? WHERE id = ?`
  );

  let assignedCount = 0;
  db.exec('BEGIN');
  for (const order of unassigned) {
    const picked = selectAgentForOrder(order, method);
    if (picked) {
      updateStmt.run(picked.agentId, method, now, order.id);
      assignedCount++;
    }
  }
  db.exec('COMMIT');

  return { assignedCount, method };
}

export interface OrderCluster {
  clusterId: string;
  label: string;
  mode: 'area' | 'distance';
  orderIds: number[];
  orderCodes: string[];
  orderCount: number;
  totalCans: number;
  areas: string[];
  pincodes: string[];
  centerLat: number;
  centerLng: number;
  estimatedRouteKm: number;
  recommendedAgentId: number | null;
  recommendedAgentName: string | null;
  orders: Array<{
    id: number;
    order_code: string;
    customer_name: string;
    area_name: string;
    pincode: string;
    can_size: string;
    can_count: number;
    preferred_time: string;
    status: string;
    assigned_agent_id: number | null;
  }>;
}

export function buildOrderClusters(options: {
  mode: 'area' | 'distance';
  radiusKm?: number;
  date?: string;
  includeAssigned?: boolean;
}): OrderCluster[] {
  const { mode, radiusKm = 3, date, includeAssigned = false } = options;

  const where = [`status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery')`];
  const params: Array<string | number> = [];

  if (!includeAssigned) {
    where.push('assigned_agent_id IS NULL');
  }
  if (date) {
    where.push('preferred_date = ?');
    params.push(date);
  }

  const rawOrders = db
    .prepare(
      `SELECT id, order_code, customer_name, area_name, pincode, lat, lng, can_size, can_count, preferred_date, preferred_time, status, assigned_agent_id
       FROM orders
       WHERE ${where.join(' AND ')}
       ORDER BY preferred_date ASC, id ASC
       LIMIT 300`
    )
    .all(...params) as Array<{
    id: number;
    order_code: string;
    customer_name: string;
    area_name: string;
    pincode: string;
    lat: number | null;
    lng: number | null;
    can_size: string;
    can_count: number;
    preferred_date: string;
    preferred_time: string;
    status: string;
    assigned_agent_id: number | null;
  }>;

  if (rawOrders.length === 0) return [];

  const enriched = rawOrders.map((o) => {
    const coords = o.lat != null && o.lng != null ? { lat: o.lat, lng: o.lng } : resolveCoordinates(o.area_name, o.pincode);
    return { ...o, lat: coords.lat, lng: coords.lng };
  });

  const groups: Array<{ label: string; items: typeof enriched }> = [];

  if (mode === 'area') {
    const map = new Map<string, typeof enriched>();
    for (const o of enriched) {
      const key = `${o.area_name.trim()} (${o.pincode.trim()})`;
      const list = map.get(key) || [];
      list.push(o);
      map.set(key, list);
    }
    for (const [label, items] of map.entries()) {
      groups.push({ label, items });
    }
  } else {
    // Spatial proximity clustering: group orders within radiusKm of each other (max 25 stops/batch)
    const remaining = [...enriched];
    let clusterIndex = 1;
    while (remaining.length > 0) {
      const seed = remaining.shift()!;
      const batch = [seed];
      let anchorLat = seed.lat;
      let anchorLng = seed.lng;

      let added = true;
      while (added && batch.length < 25) {
        added = false;
        let bestIdx = -1;
        let bestDist = Infinity;
        for (let i = 0; i < remaining.length; i++) {
          const d = haversineDistanceKm(anchorLat, anchorLng, remaining[i].lat, remaining[i].lng);
          if (d <= radiusKm && d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        if (bestIdx !== -1) {
          const next = remaining.splice(bestIdx, 1)[0];
          batch.push(next);
          anchorLat = next.lat;
          anchorLng = next.lng;
          added = true;
        }
      }

      const uniqueAreas = Array.from(new Set(batch.map((b) => b.area_name)));
      const label =
        uniqueAreas.length === 1
          ? `Zone #${clusterIndex} · ${uniqueAreas[0]} (≤${radiusKm} km)`
          : `Zone #${clusterIndex} · ${uniqueAreas.slice(0, 2).join(' + ')}${uniqueAreas.length > 2 ? ` +${uniqueAreas.length - 2}` : ''} (≤${radiusKm} km)`;

      groups.push({ label, items: batch });
      clusterIndex++;
    }
  }

  const targetDate = date || new Date().toISOString().slice(0, 10);
  const agents = getActiveAgentsWithLoad(targetDate);

  return groups
    .map((g, idx) => {
      const centerLat = Number((g.items.reduce((s, x) => s + x.lat, 0) / g.items.length).toFixed(5));
      const centerLng = Number((g.items.reduce((s, x) => s + x.lng, 0) / g.items.length).toFixed(5));

      // Estimate intra-cluster chain distance
      let estKm = 0;
      for (let i = 1; i < g.items.length; i++) {
        estKm += haversineDistanceKm(g.items[i - 1].lat, g.items[i - 1].lng, g.items[i].lat, g.items[i].lng);
      }

      // Recommend nearest active agent to cluster center (tie-broken by active load)
      let recAgent: (typeof agents)[number] | null = null;
      if (agents.length > 0) {
        const sorted = [...agents].sort((a, b) => {
          const da = haversineDistanceKm(centerLat, centerLng, a.hub_lat, a.hub_lng);
          const dbDist = haversineDistanceKm(centerLat, centerLng, b.hub_lat, b.hub_lng);
          return da - dbDist || a.active_load - b.active_load;
        });
        recAgent = sorted[0];
      }

      return {
        clusterId: `${mode}-${idx + 1}`,
        label: g.label,
        mode,
        orderIds: g.items.map((x) => x.id),
        orderCodes: g.items.map((x) => x.order_code),
        orderCount: g.items.length,
        totalCans: g.items.reduce((s, x) => s + x.can_count, 0),
        areas: Array.from(new Set(g.items.map((x) => x.area_name))),
        pincodes: Array.from(new Set(g.items.map((x) => x.pincode))),
        centerLat,
        centerLng,
        estimatedRouteKm: Number(estKm.toFixed(2)),
        recommendedAgentId: recAgent?.id ?? null,
        recommendedAgentName: recAgent?.name ?? null,
        orders: g.items.map((x) => ({
          id: x.id,
          order_code: x.order_code,
          customer_name: x.customer_name,
          area_name: x.area_name,
          pincode: x.pincode,
          can_size: x.can_size,
          can_count: x.can_count,
          preferred_time: x.preferred_time,
          status: x.status,
          assigned_agent_id: x.assigned_agent_id,
        })),
      };
    })
    .sort((a, b) => b.orderCount - a.orderCount);
}

export function assignClusterBatch(
  orderIds: number[],
  agentId: number,
  method: AssignmentMethod = 'distance'
): { assignedCount: number; agentId: number; agentName: string } | null {
  const agent = db.prepare('SELECT id, name, hub_lat, hub_lng FROM delivery_agents WHERE id = ?').get(agentId) as
    | { id: number; name: string; hub_lat: number; hub_lng: number }
    | undefined;
  if (!agent || orderIds.length === 0) return null;

  const placeholders = orderIds.map(() => '?').join(',');
  const orders = db
    .prepare(`SELECT id, area_name, pincode, lat, lng FROM orders WHERE id IN (${placeholders})`)
    .all(...orderIds) as Array<{ id: number; area_name: string; pincode: string; lat: number | null; lng: number | null }>;

  if (orders.length === 0) return null;

  // Sequence stops via nearest-neighbor from agent hub for maximum daily throughput
  const remaining = orders.map((o) => {
    const c = o.lat != null && o.lng != null ? { lat: o.lat, lng: o.lng } : resolveCoordinates(o.area_name, o.pincode);
    return { ...o, lat: c.lat, lng: c.lng };
  });

  let curLat = agent.hub_lat;
  let curLng = agent.hub_lng;
  let seq = 1;
  let clockMins = 9 * 60;
  const now = new Date().toISOString();

  const updateStmt = db.prepare(
    `UPDATE orders
     SET assigned_agent_id = ?, assignment_method = ?, route_sequence = ?, eta_time = ?, updated_at = ?
     WHERE id = ?`
  );

  db.exec('BEGIN');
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
    clockMins += (bestDist / 22) * 60 + 6;
    const h24 = Math.floor(clockMins / 60) % 24;
    const m = Math.round(clockMins % 60);
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    const eta = `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ampm}`;

    updateStmt.run(agent.id, method, seq++, eta, now, next.id);
    curLat = next.lat;
    curLng = next.lng;
  }
  db.exec('COMMIT');

  return { assignedCount: orders.length, agentId: agent.id, agentName: agent.name };
}
