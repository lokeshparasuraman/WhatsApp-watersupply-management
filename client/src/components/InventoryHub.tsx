import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  PackageCheck,
  PackageX,
  Pencil,
  Plus,
  Recycle,
  RefreshCw,
  ShoppingCart,
  Trash2,
  Truck,
  Users,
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
  filled_cans: 'Returnable Jars',
  empty_cans: 'Empty Jars',
  jars: '5L / Mini Jars',
  cases: 'PET Bottle Cases',
  accessories: 'Dispensers & Pumps',
};

const PO_STATUS_LABELS: Record<SupplierOrderRecord['status'], string> = {
  ordered: 'Ordered',
  in_transit: 'In Transit',
  received: 'Received (GRN)',
  cancelled: 'Cancelled',
};

function extractTenDigits(raw: string): string {
  let d = (raw || '').replace(/\D/g, '');
  if (d.length > 10 && d.startsWith('91')) d = d.slice(2);
  return d.slice(0, 10);
}

function isExpiringSoon(expiryDate: string): boolean {
  if (!expiryDate) return false;
  const exp = new Date(expiryDate);
  if (Number.isNaN(exp.getTime())) return false;
  const diffDays = (exp.getTime() - Date.now()) / 86400000;
  return diffDays <= 15;
}

function sanitizeNumText(raw: string, allowDecimal = false): string {
  const cleaned = allowDecimal
    ? raw.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1')
    : raw.replace(/\D/g, '');
  if (cleaned === '') return '';
  if (allowDecimal && cleaned.startsWith('0.')) return cleaned;
  return cleaned.replace(/^0+(?=\d)/, '');
}

function toNonNegInt(val: string, fallback = 0): number {
  const n = parseInt(val, 10);
  return Number.isFinite(n) ? Math.max(0, n) : fallback;
}

function toNonNegFloat(val: string, fallback = 0): number {
  const n = parseFloat(val);
  return Number.isFinite(n) ? Math.max(0, n) : fallback;
}

export function InventoryHub({ initialSubTab, onNotify }: InventoryHubProps) {
  const [subTab, setSubTab] = useState<InventoryTab>(
    initialSubTab === 'po' || initialSubTab === 'suppliers' ? initialSubTab : 'stock'
  );
  const [items, setItems] = useState<StockItemRecord[]>([]);
  const [summary, setSummary] = useState({
    totalSkus: 0,
    totalUnits: 0,
    committedCans: 0,
    actualAvailableUnits: 0,
    totalDepotPhysical: 0,
    totalEmptyCans: 0,
    totalDamagedCans: 0,
    cansWithCustomers: 0,
    lowStockCount: 0,
    expiringSoonCount: 0,
    totalValuation: 0,
  });
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [supplierOrders, setSupplierOrders] = useState<SupplierOrderRecord[]>([]);
  const [poStatusFilter, setPoStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);

  // Modals: Edit Supplier, Edit Product, GRN Receive Modal
  const [editingSupplier, setEditingSupplier] = useState<{
    id: number;
    name: string;
    contact_name: string;
    phone: string;
    email: string;
    gst_number: string;
    fssai_license: string;
    payment_terms: string;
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
    is_returnable: boolean;
    quantity_on_hand: string;
    empty_qty: string;
    damaged_qty: string;
    reorder_level: string;
    unit_cost: string;
    selling_price: string;
    batch_number: string;
    expiry_date: string;
  } | null>(null);

  const [grnModal, setGrnModal] = useState<{
    po: SupplierOrderRecord;
    batch_number: string;
    expiry_date: string;
    damaged_qty: string;
    empty_cans_sent: string;
    qc_status: 'passed' | 'partial' | 'rejected';
  } | null>(null);

  useScrollLock(editingSupplier !== null || editingProduct !== null || grnModal !== null);

  // Add Product form state
  const [newSku, setNewSku] = useState({
    sku: '',
    item_name: '',
    category: 'filled_cans',
    unit: 'jars',
    is_returnable: true,
    quantity_on_hand: '100',
    empty_qty: '40',
    reorder_level: '30',
    unit_cost: '28',
    selling_price: '90',
    batch_number: '',
    expiry_date: new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10),
  });

  // Add Supplier / Bottling Plant Form
  const [newSupplier, setNewSupplier] = useState({
    name: '',
    contact_name: '',
    phone: '',
    gst_number: '',
    fssai_license: '',
    payment_terms: 'Net 7',
    area_name: '',
    address: '',
    notes: '',
  });

  // Create Supplier Purchase Order Form
  const [newPo, setNewPo] = useState({
    po_type: 'refill_exchange' as 'refill_exchange' | 'new_purchase',
    supplier_id: 0,
    stock_item_id: 0,
    custom_item_name: '',
    quantity: '100',
    empty_cans_sent: '100',
    unit_cost: '28',
    expected_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    notes: '',
  });

  useEffect(() => {
    if (initialSubTab === 'stock' || initialSubTab === 'po' || initialSubTab === 'suppliers') {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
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
          : stockRes.items[0] ? String(stockRes.items[0].unit_cost) : prev.unit_cost;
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
      void loadAll(true);
    }
  });

  // --- Product / Stock Actions ---
  const handleAddStockItem = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createStockItem({
        ...newSku,
        quantity_on_hand: toNonNegInt(newSku.quantity_on_hand),
        empty_qty: toNonNegInt(newSku.empty_qty),
        reorder_level: toNonNegInt(newSku.reorder_level),
        unit_cost: toNonNegFloat(newSku.unit_cost),
        selling_price: toNonNegFloat(newSku.selling_price),
      });
      onNotify(`Added product "${newSku.item_name}" (${newSku.sku.toUpperCase()})`);
      setNewSku({
        sku: '',
        item_name: '',
        category: 'filled_cans',
        unit: 'jars',
        is_returnable: true,
        quantity_on_hand: '100',
        empty_qty: '40',
        reorder_level: '30',
        unit_cost: '28',
        selling_price: '90',
        batch_number: '',
        expiry_date: new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10),
      });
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
        is_returnable: editingProduct.is_returnable,
        quantity_on_hand: toNonNegInt(editingProduct.quantity_on_hand),
        empty_qty: toNonNegInt(editingProduct.empty_qty),
        damaged_qty: toNonNegInt(editingProduct.damaged_qty),
        reorder_level: toNonNegInt(editingProduct.reorder_level),
        unit_cost: toNonNegFloat(editingProduct.unit_cost),
        selling_price: toNonNegFloat(editingProduct.selling_price),
        batch_number: editingProduct.batch_number,
        expiry_date: editingProduct.expiry_date,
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

  const handleAdjustStock = async (
    item: StockItemRecord,
    delta: number,
    type: 'restock' | 'dispatch' | 'return' | 'damaged',
    note: string
  ) => {
    try {
      const res = await api.adjustStock(item.id, type, delta, note);
      onNotify(`${item.item_name} → Filled: ${res.item.quantity_on_hand}, Empty: ${res.item.empty_qty}, Damaged: ${res.item.damaged_qty}`);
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
      onNotify(`Supplier / Plant "${newSupplier.name}" added!`);
      setNewSupplier({ name: '', contact_name: '', phone: '', gst_number: '', fssai_license: '', payment_terms: 'Net 7', area_name: '', address: '', notes: '' });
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
        gst_number: editingSupplier.gst_number,
        fssai_license: editingSupplier.fssai_license,
        payment_terms: editingSupplier.payment_terms,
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

  // --- Purchase Order & GRN Actions ---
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
      const qty = Math.max(1, toNonNegInt(newPo.quantity, 1));
      const res = await api.createSupplierOrder({
        po_type: newPo.po_type,
        supplier_id: newPo.supplier_id,
        stock_item_id: newPo.stock_item_id || undefined,
        item_name: newPo.stock_item_id ? undefined : newPo.custom_item_name.trim(),
        quantity: qty,
        empty_cans_sent: newPo.po_type === 'refill_exchange' ? toNonNegInt(newPo.empty_cans_sent) : 0,
        unit_cost: toNonNegFloat(newPo.unit_cost),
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

  const handleMarkInTransit = async (po: SupplierOrderRecord) => {
    try {
      await api.updateSupplierOrderStatus(po.id, 'in_transit');
      onNotify(`${po.po_code} marked In Transit from ${po.supplier_name}`);
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message);
    }
  };

  const handleConfirmGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grnModal) return;
    const damagedQty = Math.min(grnModal.po.quantity, toNonNegInt(grnModal.damaged_qty));
    const emptiesSent = toNonNegInt(grnModal.empty_cans_sent);
    try {
      await api.updateSupplierOrderStatus(grnModal.po.id, 'received', {
        batch_number: grnModal.batch_number,
        expiry_date: grnModal.expiry_date,
        damaged_qty: damagedQty,
        empty_cans_sent: emptiesSent,
        qc_status: grnModal.qc_status,
      });
      const good = Math.max(0, grnModal.po.quantity - damagedQty);
      onNotify(
        `GRN Complete (${grnModal.po.po_code}): +${good} Filled${damagedQty > 0 ? `, ${damagedQty} Damaged` : ''}${emptiesSent > 0 ? `, -${emptiesSent} Empties swapped` : ''}`
      );
      setGrnModal(null);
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
          <h1 className="hero-title">Depot Stock & Bottling Suppliers</h1>
          <p className="hero-subtitle">
            Closed-loop jar lifecycle (Filled, Empty, With Customers, Damaged), BIS batch & expiry tracking, and GRN quality check on supplier deliveries.
          </p>
        </div>
        <button type="button" className="btn btn-glass btn-sm" onClick={() => void loadAll()}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      {/* Depot stock and actual available summary cards */}
      <div className="kpi-grid">
        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>Actual Available (Our Side)</span>
            <PackageCheck size={15} color="var(--accent-mint)" />
          </div>
          <div className="kpi-value" style={{ color: 'var(--accent-mint)' }}>
            {summary.actualAvailableUnits.toLocaleString('en-IN')}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
            {summary.totalUnits.toLocaleString('en-IN')} filled − {summary.committedCans.toLocaleString('en-IN')} committed
          </div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>Filled at Depot</span>
            <Boxes size={15} color="var(--accent-blue)" />
          </div>
          <div className="kpi-value">{summary.totalUnits.toLocaleString('en-IN')}</div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
            Total physical: {summary.totalDepotPhysical.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>Empty at Depot</span>
            <Recycle size={15} color="var(--accent-blue)" />
          </div>
          <div className="kpi-value">{summary.totalEmptyCans.toLocaleString('en-IN')}</div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>With Customers</span>
            <Users size={15} color="var(--accent-indigo)" />
          </div>
          <div className="kpi-value">{summary.cansWithCustomers.toLocaleString('en-IN')}</div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>Damaged / Leak</span>
            <PackageX size={15} color="var(--accent-rose)" />
          </div>
          <div className="kpi-value" style={{ color: summary.totalDamagedCans > 0 ? 'var(--accent-rose)' : undefined }}>
            {summary.totalDamagedCans.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>Low / Expiring</span>
            <AlertTriangle size={15} color="var(--accent-amber)" />
          </div>
          <div className="kpi-value" style={{ color: summary.lowStockCount + summary.expiringSoonCount > 0 ? 'var(--accent-amber)' : undefined }}>
            {summary.lowStockCount + summary.expiringSoonCount}
          </div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">
            <span>Stock Value</span>
            <Boxes size={15} color="var(--accent-blue)" />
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
            { id: 'po', label: 'Supplier Orders (PO / GRN)', icon: <ClipboardList size={14} />, badge: supplierOrders.filter((o) => o.status === 'ordered' || o.status === 'in_transit').length },
            { id: 'suppliers', label: 'Bottling Plants & Suppliers', icon: <Building2 size={14} />, badge: suppliers.length },
          ]}
        />
      </div>

      {loading && items.length === 0 && suppliers.length === 0 ? (
        <div className="glass-panel" style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
          Loading depot inventory & suppliers...
        </div>
      ) : subTab === 'stock' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Add Product Form */}
          <form onSubmit={handleAddStockItem} className="glass-panel responsive-form-bar">
            <div className="field-group" style={{ flex: '1 1 115px' }}>
              <label className="field-label">SKU Code</label>
              <input
                className="glass-input"
                required
                placeholder="BIS-20L"
                value={newSku.sku}
                onChange={(e) => setNewSku({ ...newSku, sku: e.target.value })}
              />
            </div>
            <div className="field-group" style={{ flex: '1 1 170px' }}>
              <label className="field-label">Product Name</label>
              <input
                className="glass-input"
                required
                placeholder="20L Mineral Water Jar"
                value={newSku.item_name}
                onChange={(e) => setNewSku({ ...newSku, item_name: e.target.value })}
              />
            </div>
            <div className="field-group" style={{ flex: '0 1 160px' }}>
              <label className="field-label">Category</label>
              <AppleSelect<string>
                value={newSku.category}
                onChange={(v) =>
                  setNewSku({
                    ...newSku,
                    category: v,
                    is_returnable: v === 'filled_cans' || v === 'empty_cans',
                  })
                }
                ariaLabel="Product category"
                options={[
                  { value: 'filled_cans', label: 'Returnable Jars' },
                  { value: 'jars', label: '5L / Mini Jars' },
                  { value: 'cases', label: 'PET Bottle Cases' },
                  { value: 'accessories', label: 'Dispensers & Pumps' },
                ]}
              />
            </div>
            <div className="field-group" style={{ width: 92 }}>
              <label className="field-label">Filled Qty</label>
              <input
                className="glass-input"
                type="text"
                inputMode="numeric"
                value={newSku.quantity_on_hand}
                onChange={(e) => setNewSku({ ...newSku, quantity_on_hand: sanitizeNumText(e.target.value) })}
              />
            </div>
            <div className="field-group" style={{ width: 92 }}>
              <label className="field-label">Empty Qty</label>
              <input
                className="glass-input"
                type="text"
                inputMode="numeric"
                value={newSku.empty_qty}
                onChange={(e) => setNewSku({ ...newSku, empty_qty: sanitizeNumText(e.target.value) })}
              />
            </div>
            <div className="field-group" style={{ width: 96 }}>
              <label className="field-label">Plant Cost ₹</label>
              <input
                className="glass-input"
                type="text"
                inputMode="decimal"
                value={newSku.unit_cost}
                onChange={(e) => setNewSku({ ...newSku, unit_cost: sanitizeNumText(e.target.value, true) })}
              />
            </div>
            <div className="field-group" style={{ width: 96 }}>
              <label className="field-label">MRP / Sell ₹</label>
              <input
                className="glass-input"
                type="text"
                inputMode="decimal"
                value={newSku.selling_price}
                onChange={(e) => setNewSku({ ...newSku, selling_price: sanitizeNumText(e.target.value, true) })}
              />
            </div>
            <div className="field-group" style={{ flex: '0 1 130px' }}>
              <label className="field-label">Batch No.</label>
              <input
                className="glass-input"
                placeholder="B-2026-12A"
                value={newSku.batch_number}
                onChange={(e) => setNewSku({ ...newSku, batch_number: e.target.value })}
              />
            </div>
            <div className="field-group" style={{ flex: '0 1 150px' }}>
              <label className="field-label">Best Before</label>
              <input
                className="glass-input"
                type="date"
                value={newSku.expiry_date}
                onChange={(e) => setNewSku({ ...newSku, expiry_date: e.target.value })}
              />
            </div>
            <button type="submit" className="btn btn-primary responsive-form-submit">
              <Plus size={15} />
              Add Product
            </button>
          </form>

          {/* Products & Closed-Loop Stock Table */}
          <div className="glass-panel table-wrap">
            {items.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-secondary)' }}>
                No products yet. Add your 20L Returnable Jars, 1L PET Cases, or Dispensers above.
              </div>
            ) : (
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>SKU & Product</th>
                    <th>Filled Ready</th>
                    <th>Empty / Damaged</th>
                    <th>Batch & Expiry</th>
                    <th>Cost / MRP</th>
                    <th>Depot Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const isLow = item.quantity_on_hand <= item.reorder_level;
                    const expSoon = isExpiringSoon(item.expiry_date);
                    const margin =
                      item.selling_price > 0
                        ? Math.round(((item.selling_price - item.unit_cost) / item.selling_price) * 100)
                        : null;
                    return (
                      <tr key={item.id}>
                        <td>
                          <div style={{ fontWeight: 700 }}>{item.item_name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {item.sku} · {CATEGORY_LABELS[item.category]}
                            {item.is_returnable ? ' · Returnable' : ''}
                          </div>
                        </td>
                        <td>
                          <span className={`pill ${isLow ? 'pill-failed' : 'pill-delivered'}`}>
                            {item.quantity_on_hand.toLocaleString('en-IN')} {item.unit}
                          </span>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
                            Reorder ≤ {item.reorder_level}
                          </div>
                        </td>
                        <td>
                          {item.is_returnable ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              <span className="pill pill-home">Empty: {item.empty_qty}</span>
                              {item.damaged_qty > 0 && <span className="pill pill-failed">Damaged: {item.damaged_qty}</span>}
                            </div>
                          ) : (
                            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                              {item.damaged_qty > 0 ? `Damaged: ${item.damaged_qty}` : 'Non-returnable'}
                            </span>
                          )}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, fontSize: 12.5 }}>{item.batch_number || '—'}</div>
                          {item.expiry_date ? (
                            <span className={`pill ${expSoon ? 'pill-picked' : 'pill-in_transit'}`} style={{ marginTop: 4 }}>
                              Exp: {item.expiry_date}
                            </span>
                          ) : (
                            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>No expiry</div>
                          )}
                        </td>
                        <td>
                          <div style={{ fontWeight: 700 }}>
                            ₹{item.unit_cost} → ₹{item.selling_price || '—'}
                          </div>
                          {margin !== null && (
                            <div style={{ fontSize: 12, color: 'var(--accent-mint)' }}>{margin}% margin</div>
                          )}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn btn-soft-blue btn-sm"
                              title="Load 10 filled cans onto delivery van"
                              disabled={item.quantity_on_hand === 0}
                              onClick={() => void handleAdjustStock(item, -10, 'dispatch', 'Loaded to delivery van')}
                            >
                              -10 Van
                            </button>
                            {item.is_returnable && (
                              <button
                                type="button"
                                className="btn btn-glass btn-sm"
                                title="Log 10 empty jars returned by van"
                                onClick={() => void handleAdjustStock(item, 10, 'return', 'Empty jars returned by van')}
                              >
                                +10 Empty
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-glass btn-sm"
                              title="Mark 1 unit cracked/leaking"
                              disabled={item.quantity_on_hand === 0}
                              onClick={() => void handleAdjustStock(item, 1, 'damaged', 'Marked cracked / leaking')}
                            >
                              Leak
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
                                  is_returnable: item.is_returnable,
                                  quantity_on_hand: String(item.quantity_on_hand),
                                  empty_qty: String(item.empty_qty),
                                  damaged_qty: String(item.damaged_qty),
                                  reorder_level: String(item.reorder_level),
                                  unit_cost: String(item.unit_cost),
                                  selling_price: String(item.selling_price),
                                  batch_number: item.batch_number,
                                  expiry_date: item.expiry_date,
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
              <div style={{ padding: '12px 14px 6px', fontWeight: 700, fontSize: 15 }}>Depot Stock Movement Ledger</div>
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Movement</th>
                    <th>Qty</th>
                    <th>Batch / Reference / Notes</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {movements.slice(0, 15).map((m) => (
                    <tr key={m.id}>
                      <td style={{ fontWeight: 600 }}>{m.item_name}</td>
                      <td>
                        <span
                          className={`pill ${
                            m.movement_type === 'restock' || m.movement_type === 'return'
                              ? 'pill-delivered'
                              : m.movement_type === 'damaged'
                                ? 'pill-failed'
                                : 'pill-picked'
                          }`}
                        >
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
          {/* Create Supplier Purchase Order (Refill Exchange or New Purchase) */}
          <form onSubmit={handleCreatePo} className="glass-panel responsive-form-bar">
            <div className="field-group" style={{ flex: '0 1 165px' }}>
              <label className="field-label">Order Type</label>
              <AppleSelect<'refill_exchange' | 'new_purchase'>
                value={newPo.po_type}
                onChange={(v) => setNewPo({ ...newPo, po_type: v })}
                ariaLabel="Purchase order type"
                options={[
                  { value: 'refill_exchange', label: 'Refill Exchange' },
                  { value: 'new_purchase', label: 'New Purchase' },
                ]}
              />
            </div>
            <div className="field-group" style={{ flex: '1 1 175px' }}>
              <label className="field-label">Bottling Plant / Supplier</label>
              <AppleSelect<number>
                value={newPo.supplier_id}
                onChange={(v) => setNewPo({ ...newPo, supplier_id: v })}
                ariaLabel="Select supplier"
                placeholder="Select Supplier"
                emptyLabel="Nothing to show"
                options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
              />
            </div>
            <div className="field-group" style={{ flex: '1 1 180px' }}>
              <label className="field-label">Product</label>
              {items.length > 0 ? (
                <AppleSelect<number>
                  value={newPo.stock_item_id}
                  onChange={(v) => {
                    const found = items.find((i) => i.id === v);
                    setNewPo({
                      ...newPo,
                      stock_item_id: v,
                      unit_cost: found ? String(found.unit_cost) : newPo.unit_cost,
                      po_type: found && !found.is_returnable ? 'new_purchase' : newPo.po_type,
                    });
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
                  placeholder="e.g. 20L Water Jar"
                  value={newPo.custom_item_name}
                  onChange={(e) => setNewPo({ ...newPo, custom_item_name: e.target.value })}
                />
              )}
            </div>
            <div className="field-group" style={{ width: 92 }}>
              <label className="field-label">Order Qty</label>
              <input
                className="glass-input"
                type="text"
                inputMode="numeric"
                required
                value={newPo.quantity}
                onChange={(e) => {
                  const v = sanitizeNumText(e.target.value);
                  setNewPo({
                    ...newPo,
                    quantity: v,
                    empty_cans_sent: newPo.po_type === 'refill_exchange' ? v : '0',
                  });
                }}
              />
            </div>
            {newPo.po_type === 'refill_exchange' && (
              <div className="field-group" style={{ width: 105 }}>
                <label className="field-label">Empties Sent</label>
                <input
                  className="glass-input"
                  type="text"
                  inputMode="numeric"
                  value={newPo.empty_cans_sent}
                  onChange={(e) => setNewPo({ ...newPo, empty_cans_sent: sanitizeNumText(e.target.value) })}
                />
              </div>
            )}
            <div className="field-group" style={{ width: 102 }}>
              <label className="field-label">Unit Cost (₹)</label>
              <input
                className="glass-input"
                type="text"
                inputMode="decimal"
                required
                value={newPo.unit_cost}
                onChange={(e) => setNewPo({ ...newPo, unit_cost: sanitizeNumText(e.target.value, true) })}
              />
            </div>
            <div className="field-group" style={{ flex: '0 1 155px' }}>
              <label className="field-label">Expected Delivery</label>
              <input
                className="glass-input"
                type="date"
                value={newPo.expected_date}
                onChange={(e) => setNewPo({ ...newPo, expected_date: e.target.value })}
              />
            </div>
            <button type="submit" className="btn btn-primary responsive-form-submit" disabled={suppliers.length === 0}>
              <ShoppingCart size={15} />
              Place PO (₹{(toNonNegInt(newPo.quantity) * toNonNegFloat(newPo.unit_cost)).toLocaleString('en-IN')})
            </button>
          </form>

          {/* Supplier Purchase Orders Table */}
          <div className="glass-panel table-wrap">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px 6px', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 700, fontSize: 15 }}>Supplier Purchase Orders & GRN</span>
              <AppleSelect<string>
                value={poStatusFilter}
                onChange={setPoStatusFilter}
                ariaLabel="Filter PO status"
                options={[
                  { value: '', label: 'All Statuses' },
                  { value: 'ordered', label: 'Ordered' },
                  { value: 'in_transit', label: 'In Transit' },
                  { value: 'received', label: 'Received (GRN)' },
                  { value: 'cancelled', label: 'Cancelled' },
                ]}
              />
            </div>

            {supplierOrders.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-secondary)' }}>
                No supplier purchase orders yet. Create a Refill Exchange or New Purchase PO above.
              </div>
            ) : (
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>PO & Type</th>
                    <th>Supplier</th>
                    <th>Product & Empties</th>
                    <th>Total Cost</th>
                    <th>Batch / QC</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {supplierOrders.map((po) => (
                    <tr key={po.id}>
                      <td>
                        <div style={{ fontWeight: 700 }}>{po.po_code}</div>
                        <span className="pill pill-home" style={{ marginTop: 4 }}>
                          {po.po_type === 'refill_exchange' ? 'Refill Swap' : 'New Purchase'}
                        </span>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{po.supplier_name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{po.supplier_phone}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{po.item_name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          Qty: {po.quantity} × ₹{po.unit_cost}
                          {po.empty_cans_sent > 0 ? ` · ${po.empty_cans_sent} empties` : ''}
                        </div>
                      </td>
                      <td style={{ fontWeight: 700 }}>₹{po.total_cost.toLocaleString('en-IN')}</td>
                      <td>
                        <div style={{ fontSize: 12.5, fontWeight: 600 }}>{po.batch_number || '—'}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          {po.expiry_date ? `Exp: ${po.expiry_date}` : `ETA: ${po.expected_date || '—'}`}
                          {po.damaged_qty > 0 ? ` · ${po.damaged_qty} dmg` : ''}
                        </div>
                      </td>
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
                              onClick={() => void handleMarkInTransit(po)}
                            >
                              <Truck size={13} />
                              In Transit
                            </button>
                          )}
                          {po.status !== 'received' && po.status !== 'cancelled' && (
                            <button
                              type="button"
                              className="btn btn-mint btn-sm"
                              onClick={() =>
                                setGrnModal({
                                  po,
                                  batch_number: `B-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}`,
                                  expiry_date: new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10),
                                  damaged_qty: '0',
                                  empty_cans_sent: String(po.empty_cans_sent),
                                  qc_status: 'passed',
                                })
                              }
                            >
                              <ClipboardCheck size={13} />
                              Receive (GRN)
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
          {/* Add Bottling Plant / Supplier Form */}
          <form onSubmit={handleAddSupplier} className="glass-panel responsive-form-bar">
            <div className="field-group" style={{ flex: '1 1 170px' }}>
              <label className="field-label">Plant / Supplier Name</label>
              <input
                className="glass-input"
                required
                placeholder="e.g. Valley Springs Bottling Plant"
                value={newSupplier.name}
                onChange={(e) => setNewSupplier({ ...newSupplier, name: e.target.value })}
              />
            </div>
            <div className="field-group" style={{ flex: '1 1 130px' }}>
              <label className="field-label">Contact Person</label>
              <input
                className="glass-input"
                placeholder="Manager name"
                value={newSupplier.contact_name}
                onChange={(e) => setNewSupplier({ ...newSupplier, contact_name: e.target.value })}
              />
            </div>
            <div className="field-group" style={{ flex: '1 1 160px' }}>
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
            <div className="field-group" style={{ flex: '1 1 140px' }}>
              <label className="field-label">GSTIN</label>
              <input
                className="glass-input"
                placeholder="29ABCDE1234F1Z5"
                value={newSupplier.gst_number}
                onChange={(e) => setNewSupplier({ ...newSupplier, gst_number: e.target.value.toUpperCase() })}
              />
            </div>
            <div className="field-group" style={{ flex: '1 1 140px' }}>
              <label className="field-label">FSSAI / ISI License</label>
              <input
                className="glass-input"
                placeholder="11223344556677"
                value={newSupplier.fssai_license}
                onChange={(e) => setNewSupplier({ ...newSupplier, fssai_license: e.target.value })}
              />
            </div>
            <div className="field-group" style={{ flex: '0 1 130px' }}>
              <label className="field-label">Payment Terms</label>
              <AppleSelect<string>
                value={newSupplier.payment_terms}
                onChange={(v) => setNewSupplier({ ...newSupplier, payment_terms: v })}
                ariaLabel="Payment terms"
                options={[
                  { value: 'Immediate', label: 'Immediate' },
                  { value: 'Net 7', label: 'Net 7 Days' },
                  { value: 'Net 15', label: 'Net 15 Days' },
                  { value: 'Net 30', label: 'Net 30 Days' },
                ]}
              />
            </div>
            <div className="field-group" style={{ flex: '1 1 130px' }}>
              <label className="field-label">Plant Location</label>
              <input
                className="glass-input"
                placeholder="e.g. Peenya"
                value={newSupplier.area_name}
                onChange={(e) => setNewSupplier({ ...newSupplier, area_name: e.target.value })}
              />
            </div>
            <button type="submit" className="btn btn-primary responsive-form-submit" disabled={newSupplier.phone.length !== 10}>
              <Plus size={15} />
              Add Supplier
            </button>
          </form>

          {/* Suppliers Table */}
          <div className="glass-panel table-wrap">
            {suppliers.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-secondary)' }}>
                No bottling plants or suppliers registered yet. Add your first plant above.
              </div>
            ) : (
              <table className="glass-table">
                <thead>
                  <tr>
                    <th>Plant / Supplier</th>
                    <th>Contact & Terms</th>
                    <th>GSTIN / FSSAI</th>
                    <th>Purchase Orders</th>
                    <th>Total Spend</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {suppliers.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <div style={{ fontWeight: 700 }}>{s.name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{s.area_name || s.address || '—'}</div>
                      </td>
                      <td>
                        <div>{s.contact_name || '—'} · {s.phone}</div>
                        <span className="pill pill-in_transit" style={{ marginTop: 4 }}>{s.payment_terms || 'Net 7'}</span>
                      </td>
                      <td>
                        <div style={{ fontSize: 12 }}>GST: {s.gst_number || '—'}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>FSSAI: {s.fssai_license || '—'}</div>
                      </td>
                      <td><span className="pill pill-home">{s.total_orders} POs</span></td>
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
                                gst_number: s.gst_number,
                                fssai_license: s.fssai_license,
                                payment_terms: s.payment_terms || 'Net 7',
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

      {/* GRN (Goods Receipt Note & QC Check) Modal */}
      {grnModal &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setGrnModal(null)}>
            <form
              onSubmit={handleConfirmGrn}
              className="glass-panel-strong modal-content modal-sheet-form"
              style={{ maxWidth: 520 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-sheet-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <ClipboardCheck size={18} color="var(--accent-mint)" />
                  <div>
                    <h3 style={{ fontSize: 17, fontWeight: 700 }}>Receive Stock (GRN) · {grnModal.po.po_code}</h3>
                    <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                      {grnModal.po.item_name} · Ordered Qty: {grnModal.po.quantity} from {grnModal.po.supplier_name}
                    </p>
                  </div>
                </div>
                <button type="button" className="apple-theme-btn" onClick={() => setGrnModal(null)} aria-label="Close">
                  <X size={16} />
                </button>
              </div>
              <div className="modal-sheet-body">
                <div className="modal-pair-row">
                  <div className="field-group">
                    <label className="field-label">Batch / Lot Number</label>
                    <input
                      className="glass-input"
                      required
                      placeholder="B-261216"
                      value={grnModal.batch_number}
                      onChange={(e) => setGrnModal({ ...grnModal, batch_number: e.target.value })}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">Best Before / Expiry</label>
                    <input
                      className="glass-input"
                      type="date"
                      required
                      value={grnModal.expiry_date}
                      onChange={(e) => setGrnModal({ ...grnModal, expiry_date: e.target.value })}
                    />
                  </div>
                </div>
                <div className="modal-pair-row">
                  <div className="field-group">
                    <label className="field-label">Damaged / Leaking Qty</label>
                    <input
                      className="glass-input"
                      type="text"
                      inputMode="numeric"
                      value={grnModal.damaged_qty}
                      onChange={(e) => {
                        const raw = sanitizeNumText(e.target.value);
                        const dmg = Math.min(grnModal.po.quantity, toNonNegInt(raw));
                        setGrnModal({
                          ...grnModal,
                          damaged_qty: raw === '' ? '' : String(dmg),
                          qc_status: dmg === 0 ? 'passed' : dmg >= grnModal.po.quantity ? 'rejected' : 'partial',
                        });
                      }}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">Empty Jars Swapped</label>
                    <input
                      className="glass-input"
                      type="text"
                      inputMode="numeric"
                      value={grnModal.empty_cans_sent}
                      onChange={(e) => setGrnModal({ ...grnModal, empty_cans_sent: sanitizeNumText(e.target.value) })}
                    />
                  </div>
                </div>
                <div className="field-group">
                  <label className="field-label">Seal & TDS Quality Check</label>
                  <AppleSelect<'passed' | 'partial' | 'rejected'>
                    value={grnModal.qc_status}
                    onChange={(v) => setGrnModal({ ...grnModal, qc_status: v })}
                    ariaLabel="QC status"
                    options={[
                      { value: 'passed', label: 'QC Passed (All Sealed & Good)' },
                      { value: 'partial', label: 'Partial Pass (Some Damaged)' },
                      { value: 'rejected', label: 'QC Rejected' },
                    ]}
                  />
                </div>
                <div className="glass-card" style={{ padding: '10px 14px', fontSize: 13 }}>
                  <strong>Net Stock Added:</strong>{' '}
                  <span style={{ color: 'var(--accent-mint)', fontWeight: 700 }}>
                    +{Math.max(0, grnModal.po.quantity - toNonNegInt(grnModal.damaged_qty))} Filled
                  </span>
                  {toNonNegInt(grnModal.damaged_qty) > 0 && (
                    <span style={{ color: 'var(--accent-rose)', marginLeft: 8 }}>
                      +{toNonNegInt(grnModal.damaged_qty)} Damaged
                    </span>
                  )}
                  {grnModal.po.po_type === 'refill_exchange' && toNonNegInt(grnModal.empty_cans_sent) > 0 && (
                    <span style={{ color: 'var(--accent-blue)', marginLeft: 8 }}>
                      -{toNonNegInt(grnModal.empty_cans_sent)} Empties
                    </span>
                  )}
                </div>
              </div>
              <div className="modal-sheet-footer">
                <button type="button" className="btn btn-glass" onClick={() => setGrnModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-mint">
                  <CheckCircle2 size={15} />
                  Confirm GRN & Restock
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Edit Supplier Sheet Modal */}
      {editingSupplier &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setEditingSupplier(null)}>
            <form
              onSubmit={handleSaveSupplier}
              className="glass-panel-strong modal-content modal-sheet-form"
              style={{ maxWidth: 540 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-sheet-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Building2 size={18} color="var(--accent-blue)" />
                  <h3 style={{ fontSize: 17, fontWeight: 700 }}>Edit Bottling Plant / Supplier</h3>
                </div>
                <button type="button" className="apple-theme-btn" onClick={() => setEditingSupplier(null)} aria-label="Close">
                  <X size={16} />
                </button>
              </div>
              <div className="modal-sheet-body">
                <div className="field-group">
                  <label className="field-label">Plant / Supplier Name</label>
                  <input
                    className="glass-input"
                    required
                    value={editingSupplier.name}
                    onChange={(e) => setEditingSupplier({ ...editingSupplier, name: e.target.value })}
                  />
                </div>
                <div className="modal-two-col">
                  <div className="field-group">
                    <label className="field-label">Contact Person</label>
                    <input
                      className="glass-input"
                      value={editingSupplier.contact_name}
                      onChange={(e) => setEditingSupplier({ ...editingSupplier, contact_name: e.target.value })}
                    />
                  </div>
                  <div className="field-group">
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
                        value={editingSupplier.phone}
                        onChange={(e) => setEditingSupplier({ ...editingSupplier, phone: extractTenDigits(e.target.value) })}
                      />
                    </div>
                  </div>
                </div>
                <div className="modal-pair-row">
                  <div className="field-group">
                    <label className="field-label">GSTIN</label>
                    <input
                      className="glass-input"
                      value={editingSupplier.gst_number}
                      onChange={(e) => setEditingSupplier({ ...editingSupplier, gst_number: e.target.value.toUpperCase() })}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">FSSAI / ISI License</label>
                    <input
                      className="glass-input"
                      value={editingSupplier.fssai_license}
                      onChange={(e) => setEditingSupplier({ ...editingSupplier, fssai_license: e.target.value })}
                    />
                  </div>
                </div>
                <div className="modal-pair-row">
                  <div className="field-group">
                    <label className="field-label">Payment Terms</label>
                    <AppleSelect<string>
                      value={editingSupplier.payment_terms}
                      onChange={(v) => setEditingSupplier({ ...editingSupplier, payment_terms: v })}
                      ariaLabel="Payment terms"
                      options={[
                        { value: 'Immediate', label: 'Immediate' },
                        { value: 'Net 7', label: 'Net 7 Days' },
                        { value: 'Net 15', label: 'Net 15 Days' },
                        { value: 'Net 30', label: 'Net 30 Days' },
                      ]}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">Area / Plant Location</label>
                    <input
                      className="glass-input"
                      value={editingSupplier.area_name}
                      onChange={(e) => setEditingSupplier({ ...editingSupplier, area_name: e.target.value })}
                    />
                  </div>
                </div>
                <div className="field-group">
                  <label className="field-label">Address</label>
                  <input
                    className="glass-input"
                    value={editingSupplier.address}
                    onChange={(e) => setEditingSupplier({ ...editingSupplier, address: e.target.value })}
                  />
                </div>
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
              style={{ maxWidth: 540 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-sheet-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Boxes size={18} color="var(--accent-blue)" />
                  <h3 style={{ fontSize: 17, fontWeight: 700 }}>Edit Product & Batch</h3>
                </div>
                <button type="button" className="apple-theme-btn" onClick={() => setEditingProduct(null)} aria-label="Close">
                  <X size={16} />
                </button>
              </div>
              <div className="modal-sheet-body">
                <div className="modal-pair-row">
                  <div className="field-group">
                    <label className="field-label">SKU</label>
                    <input
                      className="glass-input"
                      required
                      value={editingProduct.sku}
                      onChange={(e) => setEditingProduct({ ...editingProduct, sku: e.target.value })}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">Unit</label>
                    <input
                      className="glass-input"
                      required
                      value={editingProduct.unit}
                      onChange={(e) => setEditingProduct({ ...editingProduct, unit: e.target.value })}
                    />
                  </div>
                </div>
                <div className="field-group">
                  <label className="field-label">Product Name</label>
                  <input
                    className="glass-input"
                    required
                    value={editingProduct.item_name}
                    onChange={(e) => setEditingProduct({ ...editingProduct, item_name: e.target.value })}
                  />
                </div>
                <div className="modal-pair-row">
                  <div className="field-group">
                    <label className="field-label">Filled Ready</label>
                    <input
                      className="glass-input"
                      type="text"
                      inputMode="numeric"
                      value={editingProduct.quantity_on_hand}
                      onChange={(e) => setEditingProduct({ ...editingProduct, quantity_on_hand: sanitizeNumText(e.target.value) })}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">Empty at Depot</label>
                    <input
                      className="glass-input"
                      type="text"
                      inputMode="numeric"
                      value={editingProduct.empty_qty}
                      onChange={(e) => setEditingProduct({ ...editingProduct, empty_qty: sanitizeNumText(e.target.value) })}
                    />
                  </div>
                </div>
                <div className="modal-pair-row">
                  <div className="field-group">
                    <label className="field-label">Damaged Qty</label>
                    <input
                      className="glass-input"
                      type="text"
                      inputMode="numeric"
                      value={editingProduct.damaged_qty}
                      onChange={(e) => setEditingProduct({ ...editingProduct, damaged_qty: sanitizeNumText(e.target.value) })}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">Reorder Alert</label>
                    <input
                      className="glass-input"
                      type="text"
                      inputMode="numeric"
                      value={editingProduct.reorder_level}
                      onChange={(e) => setEditingProduct({ ...editingProduct, reorder_level: sanitizeNumText(e.target.value) })}
                    />
                  </div>
                </div>
                <div className="modal-pair-row">
                  <div className="field-group">
                    <label className="field-label">Plant Cost (₹)</label>
                    <input
                      className="glass-input"
                      type="text"
                      inputMode="decimal"
                      value={editingProduct.unit_cost}
                      onChange={(e) => setEditingProduct({ ...editingProduct, unit_cost: sanitizeNumText(e.target.value, true) })}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">MRP / Selling (₹)</label>
                    <input
                      className="glass-input"
                      type="text"
                      inputMode="decimal"
                      value={editingProduct.selling_price}
                      onChange={(e) => setEditingProduct({ ...editingProduct, selling_price: sanitizeNumText(e.target.value, true) })}
                    />
                  </div>
                </div>
                <div className="modal-pair-row">
                  <div className="field-group">
                    <label className="field-label">Batch No.</label>
                    <input
                      className="glass-input"
                      value={editingProduct.batch_number}
                      onChange={(e) => setEditingProduct({ ...editingProduct, batch_number: e.target.value })}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">Best Before</label>
                    <input
                      className="glass-input"
                      type="date"
                      value={editingProduct.expiry_date}
                      onChange={(e) => setEditingProduct({ ...editingProduct, expiry_date: e.target.value })}
                    />
                  </div>
                </div>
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
