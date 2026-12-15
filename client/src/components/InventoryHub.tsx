import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  Building2,
  CheckCircle2,
  ClipboardList,
  PackagePlus,
  Pencil,
  Plus,
  RefreshCw,
  ShoppingCart,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { api } from '../api';
import { useRealtimeEvent } from '../realtime';
import { useScrollLock } from '../hooks/useScrollLock';
import type { StockItemRecord, StockMovementRecord, SupplierOrderRecord, SupplierRecord } from '../types';
import { SlidingPillTabs } from './SlidingPillTabs';
import { AppleSelect } from './AppleSelect';

type InventoryTab = 'stock' | 'po' | 'suppliers';

interface InventoryHubProps {
  initialSubTab?: string;
  onNotify: (msg: string) => void;
}

const CATEGORY_LABELS: Record<StockItemRecord['category'], string> = {
  filled_cans: 'Filled Cans',
  empty_cans: 'Empty Cans',
  jars: 'Jars',
  cases: 'Bottle Cases',
  accessories: 'Accessories',
};

const PO_STATUS_LABELS: Record<SupplierOrderRecord['status'], string> = {
  ordered: 'Ordered',
  in_transit: 'In Transit',
  received: 'Received',
  cancelled: 'Cancelled',
};

function extractTenDigits(raw: string): string {
  let d = (raw || '').replace(/\D/g, '');
  if (d.length > 10 && d.startsWith('91')) d = d.slice(2);
  return d.slice(0, 10);
}

export function InventoryHub({ initialSubTab, onNotify }: InventoryHubProps) {
  const [subTab, setSubTab] = useState<InventoryTab>(
    initialSubTab === 'po' || initialSubTab === 'suppliers' ? initialSubTab : 'stock'
  );
  const [items, setItems] = useState<StockItemRecord[]>([]);
  const [summary, setSummary] = useState({ totalSkus: 0, totalUnits: 0, lowStockCount: 0, totalValuation: 0 });
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [supplierOrders, setSupplierOrders] = useState<SupplierOrderRecord[]>([]);
  const [poStatusFilter, setPoStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);

  // Edit Modals
  const [editingSupplier, setEditingSupplier] = useState<{
    id: number;
    name: string;
    contact_name: string;
    phone: string;
    email: string;
    area_name: string;
    address: string;
    notes: string;
  } | null>(null);

  const [editingProduct, setEditingProduct] = useState<{
    id: number;
    sku: string;
    item_name: string;
    category: string;
    unit: string;
    quantity_on_hand: number;
    reorder_level: number;
    unit_cost: number;
  } | null>(null);

  useScrollLock(editingSupplier !== null || editingProduct !== null);

  // Add Product / Stock Item Form
  const [newSku, setNewSku] = useState({
    sku: '',
    item_name: '',
    category: 'filled_cans',
    unit: 'cans',
    quantity_on_hand: 100,
    reorder_level: 30,
    unit_cost: 30,
  });

  // Add Supplier Form
  const [newSupplier, setNewSupplier] = useState({
    name: '',
    contact_name: '',
    phone: '',
    area_name: '',
    address: '',
    notes: '',
  });

  // Create Supplier Purchase Order Form
  const [newPo, setNewPo] = useState({
    supplier_id: 0,
    stock_item_id: 0,
    custom_item_name: '',
    quantity: 100,
    unit_cost: 30,
    expected_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    notes: '',
  });

  useEffect(() => {
    if (initialSubTab === 'stock' || initialSubTab === 'po' || initialSubTab === 'suppliers') {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [stockRes, supRes, poRes] = await Promise.all([
        api.getStock(),
        api.getSuppliers(),
        api.getSupplierOrders(poStatusFilter || undefined),
      ]);
      setItems(stockRes.items);
      setSummary(stockRes.summary);
      setMovements(stockRes.movements);
      setSuppliers(supRes.data);
      setSupplierOrders(poRes.data);

      setNewPo((prev) => {
        const validSup = supRes.data.some((s) => s.id === prev.supplier_id)
          ? prev.supplier_id
          : supRes.data[0]?.id || 0;
        const validItem = stockRes.items.some((i) => i.id === prev.stock_item_id)
          ? prev.stock_item_id
          : stockRes.items[0]?.id || 0;
        const itemCost = prev.stock_item_id
          ? prev.unit_cost
          : stockRes.items[0]?.unit_cost ?? prev.unit_cost;
        return { ...prev, supplier_id: validSup, stock_item_id: validItem, unit_cost: itemCost };
      });
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [poStatusFilter, onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useRealtimeEvent<{ scope?: string }>('DataUpdated', (payload) => {
    if (!payload?.scope || payload.scope === 'inventory') {
      void loadAll();
    }
  });

  // --- Product / Stock Actions ---
  const handleAddStockItem = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createStockItem(newSku);
      onNotify(`Added product "${newSku.item_name}" (${newSku.sku.toUpperCase()})`);
      setNewSku({ sku: '', item_name: '', category: 'filled_cans', unit: 'cans', quantity_on_hand: 100, reorder_level: 30, unit_cost: 30 });
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    try {
      await api.updateStockItem(editingProduct.id, {
        sku: editingProduct.sku,
        item_name: editingProduct.item_name,
        category: editingProduct.category,
        unit: editingProduct.unit,
        quantity_on_hand: editingProduct.quantity_on_hand,
        reorder_level: editingProduct.reorder_level,
        unit_cost: editingProduct.unit_cost,
      });
      onNotify(`Updated product "${editingProduct.item_name}"`);
      setEditingProduct(null);
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleDeleteProduct = async (item: StockItemRecord) => {
    if (!window.confirm(`Delete product "${item.item_name}" (${item.sku})?`)) return;
    try {
      await api.deleteStockItem(item.id);
      onNotify(`Deleted product "${item.item_name}"`);
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleAdjustStock = async (item: StockItemRecord, delta: number, type: 'restock' | 'dispatch') => {
    try {
      const res = await api.adjustStock(item.id, type, delta, delta > 0 ? 'Quick stock in' : 'Quick stock out');
      onNotify(`${item.item_name}: ${res.item.quantity_on_hand} ${item.unit} on hand`);
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  // --- Supplier Actions ---
  const handleAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newSupplier.phone.length !== 10) {
      onNotify('Please enter a valid 10-digit supplier mobile number.');
      return;
    }
    try {
      await api.createSupplier({ ...newSupplier, phone: `+91${newSupplier.phone}` });
      onNotify(`Supplier "${newSupplier.name}" added!`);
      setNewSupplier({ name: '', contact_name: '', phone: '', area_name: '', address: '', notes: '' });
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSupplier) return;
    if (editingSupplier.phone.length !== 10) {
      onNotify('Please enter a valid 10-digit supplier mobile number.');
      return;
    }
    try {
      await api.updateSupplier(editingSupplier.id, {
        name: editingSupplier.name,
        contact_name: editingSupplier.contact_name,
        phone: `+91${editingSupplier.phone}`,
        email: editingSupplier.email,
        area_name: editingSupplier.area_name,
        address: editingSupplier.address,
        notes: editingSupplier.notes,
      });
      onNotify(`Supplier "${editingSupplier.name}" updated!`);
      setEditingSupplier(null);
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleDeleteSupplier = async (s: SupplierRecord) => {
    if (!window.confirm(`Delete supplier "${s.name}"?`)) return;
    try {
      await api.deleteSupplier(s.id);
      onNotify(`Supplier "${s.name}" deleted.`);
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleQuickPurchaseFromSupplier = (s: SupplierRecord) => {
    setNewPo((prev) => ({ ...prev, supplier_id: s.id }));
    setSubTab('po');
  };

  // --- Purchase Order Actions ---
  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPo.supplier_id) {
      onNotify('Add and select a supplier first.');
      return;
    }
    if (!newPo.stock_item_id && !newPo.custom_item_name.trim()) {
      onNotify('Select a product or enter a product name.');
      return;
    }
    try {
      const res = await api.createSupplierOrder({
        supplier_id: newPo.supplier_id,
        stock_item_id: newPo.stock_item_id || undefined,
        item_name: newPo.stock_item_id ? undefined : newPo.custom_item_name.trim(),
        quantity: newPo.quantity,
        unit_cost: newPo.unit_cost,
        expected_date: newPo.expected_date,
        notes: newPo.notes,
      });
      onNotify(`Purchase Order ${res.po_code} created!`);
      setNewPo((prev) => ({ ...prev, custom_item_name: '', notes: '' }));
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handlePoStatus = async (po: SupplierOrderRecord, status: 'in_transit' | 'received' | 'cancelled') => {
    try {
      await api.updateSupplierOrderStatus(po.id, status);
      onNotify(
        status === 'received'
          ? `${po.po_code} received — +${po.quantity} ${po.item_name} added to stock!`
          : `${po.po_code} marked ${PO_STATUS_LABELS[status]}`
      );
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleDeletePo = async (po: SupplierOrderRecord) => {
    if (!window.confirm(`Delete purchase order ${po.po_code}?`)) return;
    try {
      await api.deleteSupplierOrder(po.id);
      onNotify(`Deleted ${po.po_code}.`);
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  return (
    <div>
      <div className="hero-header">
        <div>
          <h1 className="hero-title">Stock & Suppliers Management</h1>
          <p className="hero-subtitle">
            Manage your product catalog & warehouse stock, edit suppliers, and place supplier purchase orders that auto-restock on delivery.
          </p>
        </div>
        <button type="button" className="btn btn-glass btn-sm" onClick={() => void loadAll()}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      {/* KPI Strip */}
      <div className="kpi-grid">
        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>Products / SKUs</span>
            <Boxes size={15} color="var(--accent-blue)" />
          </div>
          <div className="kpi-value">{summary.totalSkus}</div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>Total Units on Hand</span>
            <PackagePlus size={15} color="var(--accent-mint)" />
          </div>
          <div className="kpi-value">{summary.totalUnits.toLocaleString('en-IN')}</div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>Low Stock Alerts</span>
            <AlertTriangle size={15} color="var(--accent-rose)" />
          </div>
          <div className="kpi-value" style={{ color: summary.lowStockCount > 0 ? 'var(--accent-rose)' : undefined }}>
            {summary.lowStockCount}
          </div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>Inventory Value</span>
            <Building2 size={15} color="var(--accent-indigo)" />
          </div>
          <div className="kpi-value">₹{summary.totalValuation.toLocaleString('en-IN')}</div>
        </div>
      </div>

      <div style={{ marginBottom: 20 }}>
        <SlidingPillTabs<InventoryTab>
          ariaLabel="Stock and suppliers sections"
          value={subTab}
          onChange={setSubTab}
          items={[
            { id: 'stock', label: 'Products & Stock', icon: <Boxes size={14} />, badge: summary.lowStockCount },
            { id: 'po', label: 'Supplier Orders', icon: <ClipboardList size={14} />, badge: supplierOrders.filter((o) => o.status === 'ordered' || o.status === 'in_transit').length },
            { id: 'suppliers', label: 'Suppliers', icon: <Building2 size={14} />, badge: suppliers.length },
          ]}
        />
      </div>

      {loading && items.length === 0 && suppliers.length === 0 ? (
        <div className="glass-panel" style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
          Loading inventory & suppliers...
        </div>
      ) : subTab === 'stock' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Add Product / Stock Item Form */}
          <form onSubmit={handleAddStockItem} className="glass-panel" style={{ padding: 18, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
            <div className="field-group" style={{ flex: '1 1 120px' }}>
              <label className="field-label">SKU Code</label>
              <input
                className="glass-input"
                required
                placeholder="e.g. CAN-20L"
                value={newSku.sku}
                onChange={(e) => setNewSku({ ...newSku, sku: e.target.value })}
              />
            </div>
            <div className="field-group" style={{ flex: '1 1 175px' }}>
              <label className="field-label">Product Name</label>
              <input
                className="glass-input"
                required
                placeholder="e.g. 20L Water Can"
                value={newSku.item_name}
                onChange={(e) => setNewSku({ ...newSku, item_name: e.target.value })}
              />
            </div>
            <div className="field-group" style={{ flex: '0 1 155px' }}>
              <label className="field-label">Category</label>
              <AppleSelect<string>
                value={newSku.category}
                onChange={(v) => setNewSku({ ...newSku, category: v })}
                ariaLabel="Product category"
                options={[
                  { value: 'filled_cans', label: 'Filled Cans' },
                  { value: 'empty_cans', label: 'Empty Cans' },
                  { value: 'jars', label: 'Jars' },
                  { value: 'cases', label: 'Bottle Cases' },
                  { value: 'accessories', label: 'Accessories' },
                ]}
              />
            </div>
            <div className="field-group" style={{ width: 92 }}>
              <label className="field-label">Unit</label>
              <input
                className="glass-input"
                required
                placeholder="cans"
                value={newSku.unit}
                onChange={(e) => setNewSku({ ...newSku, unit: e.target.value })}
              />
            </div>
            <div className="field-group" style={{ width: 100 }}>
              <label className="field-label">Opening Qty</label>
              <input
                className="glass-input"
                type="number"
                min={0}
                value={newSku.quantity_on_hand}
                onChange={(e) => setNewSku({ ...newSku, quantity_on_hand: Number(e.target.value) })}
              />
            </div>
            <div className="field-group" style={{ width: 108 }}>
              <label className="field-label">Reorder Alert</label>
              <input
                className="glass-input"
                type="number"
                min={0}
                value={newSku.reorder_level}
                onChange={(e) => setNewSku({ ...newSku, reorder_level: Number(e.target.value) })}
              />
            </div>
            <div className="field-group" style={{ width: 108 }}>
              <label className="field-label">Unit Cost (₹)</label>
              <input
                className="glass-input"
                type="number"
                min={0}
                value={newSku.unit_cost}
                onChange={(e) => setNewSku({ ...newSku, unit_cost: Number(e.target.value) })}
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ height: 42 }}>
              <Plus size={15} />
              Add Product
            </button>
          </form>

          {/* Products & Stock Table */}
          <div className="glass-panel table-wrap">
            {items.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-secondary)' }}>
                No products yet. Add your water cans, jars, or accessories above to start tracking stock & supplier purchases.
              </div>
            ) : (
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>SKU & Product</th>
                    <th>Category</th>
                    <th>On Hand</th>
                    <th>Reorder Level</th>
                    <th>Unit Cost</th>
                    <th>Value</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const isLow = item.quantity_on_hand <= item.reorder_level;
                    return (
                      <tr key={item.id}>
                        <td>
                          <div style={{ fontWeight: 700 }}>{item.item_name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{item.sku}</div>
                        </td>
                        <td>
                          <span className="pill pill-home">{CATEGORY_LABELS[item.category]}</span>
                        </td>
                        <td>
                          <span className={`pill ${isLow ? 'pill-failed' : 'pill-delivered'}`}>
                            {item.quantity_on_hand.toLocaleString('en-IN')} {item.unit}
                          </span>
                        </td>
                        <td>{item.reorder_level} {item.unit}</td>
                        <td>₹{item.unit_cost}</td>
                        <td style={{ fontWeight: 600 }}>₹{(item.quantity_on_hand * item.unit_cost).toLocaleString('en-IN')}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn btn-soft-blue btn-sm"
                              onClick={() => void handleAdjustStock(item, 25, 'restock')}
                            >
                              +25
                            </button>
                            <button
                              type="button"
                              className="btn btn-glass btn-sm"
                              disabled={item.quantity_on_hand === 0}
                              onClick={() => void handleAdjustStock(item, -10, 'dispatch')}
                            >
                              -10
                            </button>
                            <button
                              type="button"
                              className="btn btn-glass btn-sm"
                              onClick={() =>
                                setEditingProduct({
                                  id: item.id,
                                  sku: item.sku,
                                  item_name: item.item_name,
                                  category: item.category,
                                  unit: item.unit,
                                  quantity_on_hand: item.quantity_on_hand,
                                  reorder_level: item.reorder_level,
                                  unit_cost: item.unit_cost,
                                })
                              }
                              aria-label="Edit product"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-glass btn-sm"
                              style={{ color: 'var(--accent-rose)' }}
                              onClick={() => void handleDeleteProduct(item)}
                              aria-label="Delete product"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Recent Stock Movements */}
          {movements.length > 0 && (
            <div className="glass-panel table-wrap">
              <div style={{ padding: '12px 14px 6px', fontWeight: 700, fontSize: 15 }}>Recent Stock Movements</div>
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Type</th>
                    <th>Change</th>
                    <th>Reference / Notes</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {movements.slice(0, 15).map((m) => (
                    <tr key={m.id}>
                      <td style={{ fontWeight: 600 }}>{m.item_name}</td>
                      <td>
                        <span className={`pill ${m.quantity_delta > 0 ? 'pill-delivered' : 'pill-picked'}`}>
                          {m.quantity_delta > 0 ? <ArrowDownLeft size={12} /> : <ArrowUpRight size={12} />}
                          {m.movement_type}
                        </span>
                      </td>
                      <td style={{ fontWeight: 700, color: m.quantity_delta > 0 ? 'var(--accent-mint)' : 'var(--accent-amber)' }}>
                        {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                      </td>
                      <td style={{ color: 'var(--text-secondary)' }}>
                        {m.reference_code ? `${m.reference_code} · ` : ''}{m.notes || '—'}
                      </td>
                      <td style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>
                        {new Date(m.created_at).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : subTab === 'po' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Create Supplier Purchase Order */}
          <form onSubmit={handleCreatePo} className="glass-panel" style={{ padding: 18, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
            <div className="field-group" style={{ flex: '1 1 180px' }}>
              <label className="field-label">Supplier</label>
              <AppleSelect<number>
                value={newPo.supplier_id}
                onChange={(v) => setNewPo({ ...newPo, supplier_id: v })}
                ariaLabel="Select supplier"
                placeholder="Select Supplier"
                emptyLabel="Nothing to show"
                options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
              />
            </div>
            <div className="field-group" style={{ flex: '1 1 190px' }}>
              <label className="field-label">Product</label>
              {items.length > 0 ? (
                <AppleSelect<number>
                  value={newPo.stock_item_id}
                  onChange={(v) => {
                    const found = items.find((i) => i.id === v);
                    setNewPo({ ...newPo, stock_item_id: v, unit_cost: found ? found.unit_cost : newPo.unit_cost });
                  }}
                  ariaLabel="Select product"
                  placeholder="Select Product"
                  emptyLabel="Nothing to show"
                  options={items.map((i) => ({ value: i.id, label: `${i.item_name} (${i.sku})` }))}
                />
              ) : (
                <input
                  className="glass-input"
                  required
                  placeholder="e.g. 20L Water Can"
                  value={newPo.custom_item_name}
                  onChange={(e) => setNewPo({ ...newPo, custom_item_name: e.target.value })}
                />
              )}
            </div>
            <div className="field-group" style={{ width: 96 }}>
              <label className="field-label">Quantity</label>
              <input
                className="glass-input"
                type="number"
                min={1}
                required
                value={newPo.quantity}
                onChange={(e) => setNewPo({ ...newPo, quantity: Number(e.target.value) })}
              />
            </div>
            <div className="field-group" style={{ width: 110 }}>
              <label className="field-label">Unit Cost (₹)</label>
              <input
                className="glass-input"
                type="number"
                min={0}
                required
                value={newPo.unit_cost}
                onChange={(e) => setNewPo({ ...newPo, unit_cost: Number(e.target.value) })}
              />
            </div>
            <div className="field-group" style={{ flex: '0 1 160px' }}>
              <label className="field-label">Expected Delivery</label>
              <input
                className="glass-input"
                type="date"
                value={newPo.expected_date}
                onChange={(e) => setNewPo({ ...newPo, expected_date: e.target.value })}
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ height: 42 }} disabled={suppliers.length === 0}>
              <ShoppingCart size={15} />
              Place Order (₹{(newPo.quantity * newPo.unit_cost).toLocaleString('en-IN')})
            </button>
          </form>

          {/* Filter + Supplier Orders Table */}
          <div className="glass-panel table-wrap">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px 6px', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 700, fontSize: 15 }}>Supplier Purchase Orders</span>
              <AppleSelect<string>
                value={poStatusFilter}
                onChange={setPoStatusFilter}
                ariaLabel="Filter PO status"
                options={[
                  { value: '', label: 'All Statuses' },
                  { value: 'ordered', label: 'Ordered' },
                  { value: 'in_transit', label: 'In Transit' },
                  { value: 'received', label: 'Received' },
                  { value: 'cancelled', label: 'Cancelled' },
                ]}
              />
            </div>

            {supplierOrders.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-secondary)' }}>
                No supplier orders yet. Place a purchase order above to buy stock from a supplier.
              </div>
            ) : (
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>PO Code</th>
                    <th>Supplier</th>
                    <th>Product & Qty</th>
                    <th>Total Cost</th>
                    <th>Expected</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {supplierOrders.map((po) => (
                    <tr key={po.id}>
                      <td style={{ fontWeight: 700 }}>{po.po_code}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{po.supplier_name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{po.supplier_phone}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{po.item_name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Qty: {po.quantity} × ₹{po.unit_cost}</div>
                      </td>
                      <td style={{ fontWeight: 700 }}>₹{po.total_cost.toLocaleString('en-IN')}</td>
                      <td>{po.expected_date || '—'}</td>
                      <td>
                        <span
                          className={`pill ${
                            po.status === 'received'
                              ? 'pill-delivered'
                              : po.status === 'in_transit'
                                ? 'pill-in_transit'
                                : po.status === 'cancelled'
                                  ? 'pill-cancelled'
                                  : 'pill-picked'
                          }`}
                        >
                          {PO_STATUS_LABELS[po.status]}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          {po.status === 'ordered' && (
                            <button
                              type="button"
                              className="btn btn-glass btn-sm"
                              onClick={() => void handlePoStatus(po, 'in_transit')}
                            >
                              <Truck size={13} />
                              In Transit
                            </button>
                          )}
                          {po.status !== 'received' && po.status !== 'cancelled' && (
                            <button
                              type="button"
                              className="btn btn-mint btn-sm"
                              onClick={() => void handlePoStatus(po, 'received')}
                            >
                              <CheckCircle2 size={13} />
                              Receive Stock
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-glass btn-sm"
                            style={{ color: 'var(--accent-rose)' }}
                            onClick={() => void handleDeletePo(po)}
                            aria-label="Delete purchase order"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Add Supplier Form */}
          <form onSubmit={handleAddSupplier} className="glass-panel" style={{ padding: 18, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
            <div className="field-group" style={{ flex: '1 1 170px' }}>
              <label className="field-label">Supplier / Plant Name</label>
              <input
                className="glass-input"
                required
                placeholder="e.g. Cauvery Aqua Plant"
                value={newSupplier.name}
                onChange={(e) => setNewSupplier({ ...newSupplier, name: e.target.value })}
              />
            </div>
            <div className="field-group" style={{ flex: '1 1 140px' }}>
              <label className="field-label">Contact Person</label>
              <input
                className="glass-input"
                placeholder="Manager name"
                value={newSupplier.contact_name}
                onChange={(e) => setNewSupplier({ ...newSupplier, contact_name: e.target.value })}
              />
            </div>
            <div className="field-group" style={{ flex: '1 1 165px' }}>
              <label className="field-label">Mobile Number</label>
              <div className="phone-input-wrap">
                <span className="phone-prefix">+91</span>
                <input
                  className="glass-input phone-input"
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]{10}"
                  maxLength={10}
                  required
                  placeholder="10-digit mobile"
                  value={newSupplier.phone}
                  onChange={(e) => setNewSupplier({ ...newSupplier, phone: extractTenDigits(e.target.value) })}
                />
              </div>
            </div>
            <div className="field-group" style={{ flex: '1 1 145px' }}>
              <label className="field-label">Area / Plant Location</label>
              <input
                className="glass-input"
                placeholder="e.g. Peenya"
                value={newSupplier.area_name}
                onChange={(e) => setNewSupplier({ ...newSupplier, area_name: e.target.value })}
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ height: 42 }} disabled={newSupplier.phone.length !== 10}>
              <Plus size={15} />
              Add Supplier
            </button>
          </form>

          {/* Suppliers Table */}
          <div className="glass-panel table-wrap">
            {suppliers.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-secondary)' }}>
                No suppliers registered yet. Add your water plant or bottle suppliers above.
              </div>
            ) : (
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>Supplier</th>
                    <th>Contact</th>
                    <th>Location</th>
                    <th>Purchase Orders</th>
                    <th>Total Spend</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {suppliers.map((s) => (
                    <tr key={s.id}>
                      <td style={{ fontWeight: 700 }}>{s.name}</td>
                      <td>
                        <div>{s.contact_name || '—'}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{s.phone}</div>
                      </td>
                      <td>{s.area_name || s.address || '—'}</td>
                      <td><span className="pill pill-home">{s.total_orders} orders</span></td>
                      <td style={{ fontWeight: 700 }}>₹{s.total_spend.toLocaleString('en-IN')}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-soft-blue btn-sm"
                            onClick={() => handleQuickPurchaseFromSupplier(s)}
                          >
                            <ShoppingCart size={13} />
                            Purchase
                          </button>
                          <button
                            type="button"
                            className="btn btn-glass btn-sm"
                            onClick={() =>
                              setEditingSupplier({
                                id: s.id,
                                name: s.name,
                                contact_name: s.contact_name,
                                phone: extractTenDigits(s.phone),
                                email: s.email,
                                area_name: s.area_name,
                                address: s.address,
                                notes: s.notes,
                              })
                            }
                            aria-label="Edit supplier"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-glass btn-sm"
                            style={{ color: 'var(--accent-rose)' }}
                            onClick={() => void handleDeleteSupplier(s)}
                            aria-label="Delete supplier"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Edit Supplier Sheet Modal */}
      {editingSupplier &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setEditingSupplier(null)}>
            <form
              onSubmit={handleSaveSupplier}
              className="glass-panel-strong modal-content modal-sheet-form"
              style={{ maxWidth: 520 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-sheet-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Building2 size={18} color="var(--accent-blue)" />
                  <h3 style={{ fontSize: 17, fontWeight: 700 }}>Edit Supplier</h3>
                </div>
                <button type="button" className="apple-theme-btn" onClick={() => setEditingSupplier(null)} aria-label="Close">
                  <X size={16} />
                </button>
              </div>
              <div className="modal-sheet-body">
                <input
                  className="glass-input"
                  required
                  placeholder="Supplier Name"
                  value={editingSupplier.name}
                  onChange={(e) => setEditingSupplier({ ...editingSupplier, name: e.target.value })}
                />
                <div className="modal-two-col">
                  <input
                    className="glass-input"
                    placeholder="Contact Person"
                    value={editingSupplier.contact_name}
                    onChange={(e) => setEditingSupplier({ ...editingSupplier, contact_name: e.target.value })}
                  />
                  <div className="phone-input-wrap">
                    <span className="phone-prefix">+91</span>
                    <input
                      className="glass-input phone-input"
                      type="tel"
                      inputMode="numeric"
                      pattern="[0-9]{10}"
                      maxLength={10}
                      required
                      placeholder="10-digit mobile"
                      value={editingSupplier.phone}
                      onChange={(e) => setEditingSupplier({ ...editingSupplier, phone: extractTenDigits(e.target.value) })}
                    />
                  </div>
                </div>
                <div className="modal-pair-row">
                  <input
                    className="glass-input"
                    placeholder="Area / Plant Location"
                    value={editingSupplier.area_name}
                    onChange={(e) => setEditingSupplier({ ...editingSupplier, area_name: e.target.value })}
                  />
                  <input
                    className="glass-input"
                    type="email"
                    placeholder="Email (optional)"
                    value={editingSupplier.email}
                    onChange={(e) => setEditingSupplier({ ...editingSupplier, email: e.target.value })}
                  />
                </div>
                <input
                  className="glass-input"
                  placeholder="Address"
                  value={editingSupplier.address}
                  onChange={(e) => setEditingSupplier({ ...editingSupplier, address: e.target.value })}
                />
                <input
                  className="glass-input"
                  placeholder="Notes"
                  value={editingSupplier.notes}
                  onChange={(e) => setEditingSupplier({ ...editingSupplier, notes: e.target.value })}
                />
              </div>
              <div className="modal-sheet-footer">
                <button type="button" className="btn btn-glass" onClick={() => setEditingSupplier(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={editingSupplier.phone.length !== 10}>
                  Save Supplier
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Edit Product Sheet Modal */}
      {editingProduct &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setEditingProduct(null)}>
            <form
              onSubmit={handleSaveProduct}
              className="glass-panel-strong modal-content modal-sheet-form"
              style={{ maxWidth: 520 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-sheet-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Boxes size={18} color="var(--accent-blue)" />
                  <h3 style={{ fontSize: 17, fontWeight: 700 }}>Edit Product</h3>
                </div>
                <button type="button" className="apple-theme-btn" onClick={() => setEditingProduct(null)} aria-label="Close">
                  <X size={16} />
                </button>
              </div>
              <div className="modal-sheet-body">
                <div className="modal-pair-row">
                  <input
                    className="glass-input"
                    required
                    placeholder="SKU"
                    value={editingProduct.sku}
                    onChange={(e) => setEditingProduct({ ...editingProduct, sku: e.target.value })}
                  />
                  <input
                    className="glass-input"
                    required
                    placeholder="Unit (e.g. cans)"
                    value={editingProduct.unit}
                    onChange={(e) => setEditingProduct({ ...editingProduct, unit: e.target.value })}
                  />
                </div>
                <input
                  className="glass-input"
                  required
                  placeholder="Product Name"
                  value={editingProduct.item_name}
                  onChange={(e) => setEditingProduct({ ...editingProduct, item_name: e.target.value })}
                />
                <AppleSelect<string>
                  value={editingProduct.category}
                  onChange={(v) => setEditingProduct({ ...editingProduct, category: v })}
                  ariaLabel="Category"
                  options={[
                    { value: 'filled_cans', label: 'Filled Cans' },
                    { value: 'empty_cans', label: 'Empty Cans' },
                    { value: 'jars', label: 'Jars' },
                    { value: 'cases', label: 'Bottle Cases' },
                    { value: 'accessories', label: 'Accessories' },
                  ]}
                />
                <div className="modal-pair-row">
                  <input
                    className="glass-input"
                    type="number"
                    min={0}
                    placeholder="Qty on Hand"
                    value={editingProduct.quantity_on_hand}
                    onChange={(e) => setEditingProduct({ ...editingProduct, quantity_on_hand: Number(e.target.value) })}
                  />
                  <input
                    className="glass-input"
                    type="number"
                    min={0}
                    placeholder="Reorder Level"
                    value={editingProduct.reorder_level}
                    onChange={(e) => setEditingProduct({ ...editingProduct, reorder_level: Number(e.target.value) })}
                  />
                </div>
                <input
                  className="glass-input"
                  type="number"
                  min={0}
                  placeholder="Unit Cost ₹"
                  value={editingProduct.unit_cost}
                  onChange={(e) => setEditingProduct({ ...editingProduct, unit_cost: Number(e.target.value) })}
                />
              </div>
              <div className="modal-sheet-footer">
                <button type="button" className="btn btn-glass" onClick={() => setEditingProduct(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save Product
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
}
