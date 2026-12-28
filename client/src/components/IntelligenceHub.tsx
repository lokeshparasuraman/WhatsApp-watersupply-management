import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Calendar,
  Compass,
  Layers,
  MapPin,
  Navigation,
  RefreshCw,
  Send,
  Sparkles,
  TrendingUp,
  Truck,
  UserCheck,
} from 'lucide-react';
import { api } from '../api';
import type { AgentRoutePlan, DeliveryAgent, DepotSettings, OrderCluster } from '../types';
import { SlidingPillTabs } from './SlidingPillTabs';
import { AppleSelect } from './AppleSelect';

type IntelSubTab = 'clusters' | 'routes' | 'forecast';

interface IntelligenceHubProps {
  initialSubTab?: string;
  onNotify: (msg: string) => void;
}

export function IntelligenceHub({ initialSubTab, onNotify }: IntelligenceHubProps) {
  const [subTab, setSubTab] = useState<IntelSubTab>(
    initialSubTab && ['clusters', 'routes', 'forecast'].includes(initialSubTab)
      ? (initialSubTab as IntelSubTab)
      : 'clusters'
  );
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [clusterMode, setClusterMode] = useState<'distance' | 'area'>('distance');
  const [radiusKm, setRadiusKm] = useState<number>(3);
  const [clusterScope, setClusterScope] = useState<'unassigned' | 'assigned' | 'all'>('all');

  const [clusters, setClusters] = useState<OrderCluster[]>([]);
  const [agents, setAgents] = useState<DeliveryAgent[]>([]);
  const [clusterAgentPick, setClusterAgentPick] = useState<Record<string, number>>({});
  const [assigningClusterId, setAssigningClusterId] = useState<string | null>(null);

  const [routes, setRoutes] = useState<AgentRoutePlan[]>([]);
  const [depot, setDepot] = useState<DepotSettings>({
    name: 'Central Water Depot',
    address: '',
    pincode: '560038',
    lat: 12.9784,
    lng: 77.6408,
    shiftStartHour: 9,
    avgSpeedKmh: 22,
    stopServiceMins: 6,
    vehicleCapacityCans: 40,
  });
  const [showDepotForm, setShowDepotForm] = useState(false);
  const [savingDepot, setSavingDepot] = useState(false);
  const [schedulingAll, setSchedulingAll] = useState(false);
  const [forecast, setForecast] = useState<Awaited<ReturnType<typeof api.getForecast>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [optimizing, setOptimizing] = useState(false);

  useEffect(() => {
    if (initialSubTab && ['clusters', 'routes', 'forecast'].includes(initialSubTab)) {
      setSubTab(initialSubTab as IntelSubTab);
    }
  }, [initialSubTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, aRes, rRes, fRes, dRes] = await Promise.all([
        api.getOrderClusters({
          mode: clusterMode,
          radiusKm,
          includeAssigned: clusterScope !== 'unassigned',
        }),
        api.getAgents(date),
        api.getRoutePlan(date),
        api.getForecast(),
        api.getDepotSettings(),
      ]);
      const scopedClusters =
        clusterScope === 'assigned'
          ? cRes.clusters
              .map((cl) => {
                const kept = cl.orders.filter((o) => o.assigned_agent_id != null);
                if (kept.length === 0) return null;
                return {
                  ...cl,
                  orders: kept,
                  orderIds: kept.map((o) => o.id),
                  orderCodes: kept.map((o) => o.order_code),
                  orderCount: kept.length,
                  totalCans: kept.reduce((s, o) => s + Number(o.can_count || 0), 0),
                };
              })
              .filter((x): x is OrderCluster => x !== null)
          : cRes.clusters;
      setClusters(scopedClusters);
      setAgents(aRes.data);
      setRoutes(rRes.routes);
      setForecast(fRes);
      if (dRes?.depot) setDepot(dRes.depot);
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [clusterMode, radiusKm, clusterScope, date, onNotify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAssignCluster = async (cluster: OrderCluster) => {
    const chosenAgentId = clusterAgentPick[cluster.clusterId] || cluster.recommendedAgentId || agents[0]?.id;
    if (!chosenAgentId) return;
    setAssigningClusterId(cluster.clusterId);
    try {
      const res = await api.assignOrderCluster(
        cluster.orderIds,
        chosenAgentId,
        cluster.mode === 'area' ? 'area' : 'distance'
      );
      onNotify(
        `Assigned ${res.assignedCount} grouped orders to ${res.agentName} with optimized stop sequence & ETAs!`
      );
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setAssigningClusterId(null);
    }
  };

  const handleOptimize = async (notifyWhatsApp: boolean) => {
    setOptimizing(true);
    try {
      const res = await api.optimizeRoutes(date, notifyWhatsApp);
      setRoutes(res.routes);
      onNotify(
        notifyWhatsApp
          ? `Optimized ${res.updatedStops} stops & sent ${res.notifiedCount} WhatsApp ETA messages!`
          : `Optimized ${res.updatedStops} delivery stops for ${date}!`
      );
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setOptimizing(false);
    }
  };

  const handleSaveDepot = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDepot(true);
    try {
      const res = await api.saveDepotSettings({ ...depot, lat: 0, lng: 0 });
      setDepot(res.depot);
      setShowDepotForm(false);
      onNotify(`Start point updated to ${res.depot.name} (${res.depot.pincode}).`);
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setSavingDepot(false);
    }
  };

  const handleScheduleAll = async () => {
    setSchedulingAll(true);
    try {
      const res = await api.scheduleAllByDistance(date, false);
      setRoutes(res.routes);
      onNotify(
        `Scheduled ${res.assignedOrders} unassigned orders & optimized ${res.totalStops} stops from ${depot.name} (2-Opt).`
      );
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setSchedulingAll(false);
    }
  };

  const handleSendReminder = async (customerId: number, name: string) => {
    try {
      await api.sendReorderReminder(customerId);
      onNotify(`Proactive WhatsApp reorder reminder sent to ${name}!`);
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const totalKmSaved = routes.reduce((s, r) => s + r.kmSaved, 0);
  const totalStops = routes.reduce((s, r) => s + r.totalStops, 0);

  return (
    <div>
      <div className="hero-header">
        <div>
          <h1 className="hero-title">On-Demand Dispatch & Route AI</h1>
          <p className="hero-subtitle">
            Group orders by area or stop-to-stop proximity distance to maximize daily deliveries, optimize routes, and forecast demand.
          </p>
        </div>

        <SlidingPillTabs<IntelSubTab>
          ariaLabel="Dispatch and Intelligence views"
          value={subTab}
          onChange={setSubTab}
          items={[
            { id: 'clusters', label: 'Cluster Dispatch', icon: <Layers size={14} />, badge: clusters.length },
            { id: 'routes', label: 'Route & ETA Planner', icon: <Compass size={14} /> },
            { id: 'forecast', label: 'Demand & Reminders', icon: <TrendingUp size={14} /> },
          ]}
        />
      </div>

      {/* TAB 1: ON-DEMAND ORDER GROUPING BY AREA OR PROXIMITY DISTANCE */}
      {subTab === 'clusters' && (
        <>
          <div
            className="glass-panel"
            style={{
              padding: '16px 20px',
              marginBottom: 18,
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', flex: '1 1 auto', minWidth: 0, maxWidth: '100%' }}>
              <SlidingPillTabs<'distance' | 'area'>
                ariaLabel="Grouping strategy"
                value={clusterMode}
                onChange={setClusterMode}
                items={[
                  { id: 'distance', label: 'Group by Distance', icon: <Compass size={13} /> },
                  { id: 'area', label: 'Group by Area / Pincode', icon: <MapPin size={13} /> },
                ]}
              />

              {clusterMode === 'distance' && (
                <AppleSelect<number>
                  value={radiusKm}
                  onChange={(val) => setRadiusKm(val)}
                  ariaLabel="Proximity radius"
                  options={[
                    { value: 2, label: 'Within 2 km radius' },
                    { value: 3, label: 'Within 3 km radius' },
                    { value: 5, label: 'Within 5 km radius' },
                    { value: 8, label: 'Within 8 km radius' },
                  ]}
                />
              )}

              <SlidingPillTabs<'unassigned' | 'assigned' | 'all'>
                ariaLabel="Filter cluster orders"
                value={clusterScope}
                onChange={setClusterScope}
                items={[
                  { id: 'unassigned', label: 'Unassigned' },
                  { id: 'assigned', label: 'Assigned' },
                  { id: 'all', label: 'All Active' },
                ]}
              />
            </div>

            <button type="button" className="btn btn-glass btn-sm" onClick={loadAll}>
              <RefreshCw size={14} />
              Refresh Groups
            </button>
          </div>

          {loading ? (
            <div className="glass-panel" style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
              Grouping active orders for maximum daily delivery density...
            </div>
          ) : clusters.length === 0 ? (
            <div className="glass-panel" style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
              <Layers size={28} style={{ opacity: 0.4, marginBottom: 8 }} />
              <div style={{ marginBottom: 14 }}>
                {clusterScope === 'unassigned'
                  ? 'No unassigned active orders to group right now.'
                  : clusterScope === 'assigned'
                    ? 'No assigned active orders found.'
                    : 'No active orders to group right now.'}
              </div>
              {clusterScope === 'unassigned' && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setClusterScope('assigned')}
                >
                  Show Assigned Orders
                </button>
              )}
            </div>
          ) : (
            <div className="delivery-grid">
              {clusters.map((cluster) => {
                const selectedAgentId =
                  clusterAgentPick[cluster.clusterId] || cluster.recommendedAgentId || agents[0]?.id || 1;
                return (
                  <div
                    key={cluster.clusterId}
                    className="glass-panel"
                    style={{ padding: 20, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 14 }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                        <div style={{ fontWeight: 700, fontSize: 15.5, minWidth: 0, flex: '1 1 160px' }}>{cluster.label}</div>
                        <span className="pill pill-delivered">{cluster.estimatedRouteKm} km spread</span>
                      </div>

                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                        <span className="pill pill-order_made">{cluster.orderCount} orders</span>
                        <span className="pill pill-in_transit">{cluster.totalCans} total cans</span>
                        <span className="pill pill-home">{cluster.pincodes.join(', ')}</span>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflowY: 'auto', minWidth: 0 }}>
                        {cluster.orders.slice(0, 8).map((o) => {
                          const assignedAgent = o.assigned_agent_id
                            ? agents.find((a) => a.id === o.assigned_agent_id)?.name
                            : null;
                          return (
                            <div
                              key={o.id}
                              className="glass-card"
                              style={{ padding: '8px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12.5, minWidth: 0 }}
                            >
                              <span style={{ minWidth: 0, flex: '1 1 160px' }}>
                                <strong>{o.order_code}</strong> · {o.customer_name} ({o.area_name})
                                {assignedAgent ? (
                                  <span className="pill pill-delivered" style={{ marginLeft: 6, fontSize: 10, padding: '1px 6px' }}>
                                    {assignedAgent}
                                  </span>
                                ) : (
                                  <span className="pill pill-picked" style={{ marginLeft: 6, fontSize: 10, padding: '1px 6px' }}>
                                    Unassigned
                                  </span>
                                )}
                              </span>
                              <span style={{ fontWeight: 600, color: '#0071e3', flexShrink: 0 }}>
                                {o.can_count} × {o.can_size}
                              </span>
                            </div>
                          );
                        })}
                        {cluster.orders.length > 8 && (
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center', paddingTop: 4 }}>
                            +{cluster.orders.length - 8} more orders in this cluster
                          </div>
                        )}
                      </div>
                    </div>

                    {(() => {
                      const allAssigned =
                        cluster.orders.length > 0 && cluster.orders.every((o) => o.assigned_agent_id != null);
                      const assignedIds = new Set(
                        cluster.orders.map((o) => o.assigned_agent_id).filter((id): id is number => id != null)
                      );
                      const singleCurrentAgentId = assignedIds.size === 1 ? Array.from(assignedIds)[0] : null;
                      const otherAgents = singleCurrentAgentId
                        ? agents.filter((a) => a.id !== singleCurrentAgentId)
                        : agents;
                      const effectiveAgentId =
                        clusterAgentPick[cluster.clusterId] ||
                        (allAssigned && otherAgents.length > 0 ? otherAgents[0].id : selectedAgentId);
                      const isSameAsCurrent = allAssigned && singleCurrentAgentId === effectiveAgentId;

                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
                          <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                            {allAssigned
                              ? otherAgents.length > 0
                                ? 'Reassign to Another Delivery Partner'
                                : 'Already Assigned (add another delivery partner to reassign)'
                              : `On-Demand Partner (Recommended: ${cluster.recommendedAgentName || 'Any'})`}
                          </label>
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                            <AppleSelect<number>
                              style={{ flex: '1 1 170px', minWidth: 0, maxWidth: '100%' }}
                              value={effectiveAgentId}
                              ariaLabel={allAssigned ? 'Select another delivery partner' : 'Select delivery partner'}
                              onChange={(val) =>
                                setClusterAgentPick((prev) => ({
                                  ...prev,
                                  [cluster.clusterId]: val,
                                }))
                              }
                              options={agents.map((a) => ({
                                value: a.id,
                                label:
                                  a.id === singleCurrentAgentId
                                    ? `${a.name} (Current)`
                                    : `${a.name} (${a.pending_today} active)`,
                              }))}
                            />
                            <button
                              type="button"
                              className={`btn btn-sm ${allAssigned ? 'btn-soft-blue' : 'btn-primary'}`}
                              disabled={assigningClusterId === cluster.clusterId || isSameAsCurrent}
                              onClick={() => {
                                setClusterAgentPick((prev) => ({
                                  ...prev,
                                  [cluster.clusterId]: effectiveAgentId,
                                }));
                                void handleAssignCluster({
                                  ...cluster,
                                  recommendedAgentId: effectiveAgentId,
                                });
                              }}
                            >
                              <UserCheck size={14} />
                              {assigningClusterId === cluster.clusterId
                                ? allAssigned
                                  ? 'Reassigning...'
                                  : 'Assigning...'
                                : allAssigned
                                  ? 'Reassign Group'
                                  : 'Assign Group'}
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* TAB 2: ROUTE & ETA PLANNER */}
      {subTab === 'routes' && (
        <>
          <div
            className="glass-panel"
            style={{
              padding: '16px 20px',
              marginBottom: 18,
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', flex: '1 1 auto', minWidth: 0, maxWidth: '100%' }}>
              <Calendar size={16} color="#0071e3" />
              <input type="date" className="glass-input" value={date} onChange={(e) => setDate(e.target.value)} />
              <span className="pill pill-order_made">{totalStops} Active Stops</span>
              <span className="pill pill-delivered">{totalKmSaved.toFixed(1)} km Saved Today</span>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-glass btn-sm"
                onClick={() => setShowDepotForm((v) => !v)}
              >
                <MapPin size={14} />
                Start: {depot.name} ({depot.pincode})
              </button>
              <button
                type="button"
                className="btn btn-indigo btn-sm"
                onClick={handleScheduleAll}
                disabled={schedulingAll || optimizing}
              >
                <Layers size={14} />
                {schedulingAll ? 'Scheduling...' : 'Schedule All by Distance'}
              </button>
              <button type="button" className="btn btn-glass btn-sm" onClick={() => handleOptimize(false)} disabled={optimizing}>
                <Sparkles size={14} />
                Re-Optimize (2-Opt)
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => handleOptimize(true)} disabled={optimizing}>
                <Send size={14} />
                {optimizing ? 'Publishing...' : 'Send WhatsApp ETAs'}
              </button>
            </div>
          </div>

          {showDepotForm && (
            <form onSubmit={handleSaveDepot} className="glass-panel responsive-form-bar" style={{ marginBottom: 18 }}>
              <div className="field-group" style={{ flex: '2 1 180px' }}>
                <label className="field-label">Depot / Start Point Name</label>
                <input
                  className="glass-input"
                  required
                  value={depot.name}
                  onChange={(e) => setDepot((d) => ({ ...d, name: e.target.value }))}
                />
              </div>
              <div className="field-group" style={{ flex: '1 1 120px' }}>
                <label className="field-label">Start Pincode</label>
                <input
                  className="glass-input"
                  required
                  maxLength={6}
                  value={depot.pincode}
                  onChange={(e) => setDepot((d) => ({ ...d, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                />
              </div>
              <div className="field-group" style={{ flex: '1 1 110px' }}>
                <label className="field-label">Start Hour (24h)</label>
                <input
                  type="number"
                  min={4}
                  max={16}
                  className="glass-input"
                  value={depot.shiftStartHour}
                  onChange={(e) => setDepot((d) => ({ ...d, shiftStartHour: Number(e.target.value) }))}
                />
              </div>
              <div className="field-group" style={{ flex: '1 1 110px' }}>
                <label className="field-label">Speed (km/h)</label>
                <input
                  type="number"
                  min={5}
                  max={80}
                  className="glass-input"
                  value={depot.avgSpeedKmh}
                  onChange={(e) => setDepot((d) => ({ ...d, avgSpeedKmh: Number(e.target.value) }))}
                />
              </div>
              <div className="field-group" style={{ flex: '1 1 120px' }}>
                <label className="field-label">Van Cap (cans)</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  className="glass-input"
                  value={depot.vehicleCapacityCans}
                  onChange={(e) => setDepot((d) => ({ ...d, vehicleCapacityCans: Number(e.target.value) }))}
                />
              </div>
              <button type="submit" className="btn btn-primary responsive-form-submit" disabled={savingDepot}>
                {savingDepot ? 'Saving...' : 'Save Start Point'}
              </button>
            </form>
          )}

          {loading ? (
            <div className="glass-panel" style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
              Calculating optimal routes...
            </div>
          ) : (
            <div className="delivery-grid">
              {routes.map((r) => (
                <div key={r.agentId} className="glass-panel" style={{ padding: 20 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                    <div style={{ minWidth: 0, flex: '1 1 160px' }}>
                      <div style={{ fontWeight: 700, fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Truck size={16} color="#0071e3" style={{ flexShrink: 0 }} />
                        <span style={{ minWidth: 0 }}>{r.agentName}</span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                        {r.vehicleInfo} · {r.algorithm || '2-Opt'}
                      </div>
                    </div>
                    <span className="pill pill-delivered">{r.optimizedKm} km</span>
                  </div>

                  <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
                    <span className="pill pill-home">{r.totalStops} stops</span>
                    <span className="pill pill-order_made">{r.totalCans} cans</span>
                    {r.tripsNeeded && r.tripsNeeded > 1 && (
                      <span className="pill pill-commercial">{r.tripsNeeded} trips</span>
                    )}
                    {r.totalDurationMins ? (
                      <span className="pill pill-in_transit">~{r.totalDurationMins} min</span>
                    ) : null}
                    {r.returnToDepotKm ? (
                      <span className="pill" style={{ background: 'rgba(100,116,139,0.12)', color: 'var(--text-secondary)' }}>
                        Return {r.returnToDepotKm} km
                      </span>
                    ) : null}
                    {r.kmSaved > 0 && <span className="pill pill-picked">Saved {r.kmSaved} km</span>}
                  </div>

                  {r.stops.length === 0 ? (
                    <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: '12px 0' }}>
                      No pending stops assigned for {date}.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {r.stops.map((stop) => (
                        <div
                          key={stop.id}
                          className="glass-card"
                          style={{ padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}
                        >
                          <div style={{ minWidth: 0, flex: '1 1 170px' }}>
                            <div style={{ fontWeight: 600, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span>#{stop.sequence} · {stop.customer_name} ({stop.order_code})</span>
                              {stop.order_source && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 700,
                                    padding: '1px 6px',
                                    borderRadius: 99,
                                    background: stop.order_source === 'whatsapp' ? 'rgba(22,163,74,0.14)' : 'rgba(0,113,227,0.12)',
                                    color: stop.order_source === 'whatsapp' ? '#15803d' : '#0071e3',
                                  }}
                                >
                                  {stop.order_source === 'whatsapp' ? 'WA' : stop.order_source === 'phone' ? 'PH' : 'WEB'}
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                              {stop.area_name} · {stop.can_count} × {stop.can_size} · +{stop.distanceFromPrevKm} km
                              {typeof stop.distanceFromStartKm === 'number'
                                ? ` · ${stop.distanceFromStartKm} km from start`
                                : ''}
                            </div>
                          </div>
                          <span className="pill pill-in_transit" style={{ flexShrink: 0 }}>
                            <Navigation size={11} />
                            {stop.eta}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* TAB 3: DEMAND FORECAST & PROACTIVE REMINDERS */}
      {subTab === 'forecast' && forecast && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="glass-panel" style={{ padding: 22 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
              <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                <h2 style={{ fontSize: 18, fontWeight: 700 }}>Area-Wise Tomorrow Demand Forecast</h2>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                  Predicted can requirements & recommended vehicles per delivery zone
                </p>
              </div>
              <button type="button" className="btn btn-glass btn-sm" onClick={loadAll}>
                <RefreshCw size={14} />
                Recalculate
              </button>
            </div>

            <div className="desktop-table-only table-wrap" style={{ padding: 0 }}>
              <table className="glass-table" style={{ minWidth: 640 }}>
                <thead>
                  <tr>
                    <th>Delivery Zone</th>
                    <th>Pincode</th>
                    <th>Historical Orders</th>
                    <th>Predicted Tomorrow</th>
                    <th>Recommended Vehicles</th>
                  </tr>
                </thead>
                <tbody>
                  {forecast.areaForecast.map((a) => (
                    <tr key={`${a.area_name}-${a.pincode}`}>
                      <td style={{ fontWeight: 600 }}>{a.area_name}</td>
                      <td>{a.pincode}</td>
                      <td>{a.historical_orders.toLocaleString('en-IN')}</td>
                      <td>
                        <span className="pill pill-order_made">{a.predictedTomorrowCans} cans</span>
                      </td>
                      <td>
                        <span className="pill pill-in_transit">{a.recommendedVehicles} vehicle(s)</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards-only">
              <div className="mobile-card-list">
                {forecast.areaForecast.map((a) => (
                  <div key={`${a.area_name}-${a.pincode}`} className="mobile-order-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontWeight: 700, fontSize: 14.5 }}>{a.area_name}</span>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{a.pincode}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <span className="pill pill-order_made">{a.predictedTomorrowCans} cans tomorrow</span>
                      <span className="pill pill-in_transit">{a.recommendedVehicles} vehicle(s)</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      Historical orders: {a.historical_orders.toLocaleString('en-IN')}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="forecast-two-col">
            <div className="glass-panel" style={{ padding: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 16, marginBottom: 12 }}>
                <BellRing size={17} color="#0071e3" />
                Proactive Low-Water Reminders
              </div>
              {forecast.reorderReminders.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No customers due for reminder right now.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {forecast.reorderReminders.map((c) => (
                    <div
                      key={c.id}
                      className="glass-card"
                      style={{ padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
                    >
                      <div style={{ minWidth: 0, flex: '1 1 160px' }}>
                        <div style={{ fontWeight: 600, fontSize: 14 }}>{c.name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {c.area_name} · Last ordered {c.daysSinceLastOrder}d ago · Suggest {c.suggestedCans} cans
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => handleSendReminder(c.id, c.name)}
                      >
                        <Send size={13} />
                        Remind
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="glass-panel" style={{ padding: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 16, marginBottom: 12 }}>
                <AlertTriangle size={17} color="#e11d48" />
                Stopped Ordering / Churn Alerts
              </div>
              {forecast.churnAlerts.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>All regular customers are ordering on schedule!</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {forecast.churnAlerts.map((c) => (
                    <div
                      key={c.id}
                      className="glass-card"
                      style={{ padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
                    >
                      <div style={{ minWidth: 0, flex: '1 1 160px' }}>
                        <div style={{ fontWeight: 600, fontSize: 14 }}>{c.name}</div>
                        <div style={{ fontSize: 12, color: '#e11d48', fontWeight: 500 }}>
                          {c.area_name} · Inactive for {c.daysSinceLastOrder} days
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-glass btn-sm"
                        onClick={() => handleSendReminder(c.id, c.name)}
                      >
                        Win-Back WA
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
