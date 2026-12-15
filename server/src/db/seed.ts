import { db, getCanUnitPrice, generateInvoiceNumber } from './database.js';
import { SERVICE_LOCATIONS } from './geo.js';

export function upsertCustomer(data: {
  whatsapp_number: string;
  name: string;
  address?: string;
  area_name?: string;
  pincode?: string;
  landmark?: string;
  lat?: number | null;
  lng?: number | null;
  preferred_lang?: string;
}): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO customers (whatsapp_number, name, address, area_name, pincode, landmark, lat, lng, preferred_lang, last_order_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(whatsapp_number) DO UPDATE SET
       name = COALESCE(NULLIF(excluded.name, ''), customers.name),
       address = COALESCE(NULLIF(excluded.address, ''), customers.address),
       area_name = COALESCE(NULLIF(excluded.area_name, ''), customers.area_name),
       pincode = COALESCE(NULLIF(excluded.pincode, ''), customers.pincode),
       landmark = COALESCE(NULLIF(excluded.landmark, ''), customers.landmark),
       lat = COALESCE(excluded.lat, customers.lat),
       lng = COALESCE(excluded.lng, customers.lng),
       last_order_at = excluded.last_order_at`
  ).run(
    data.whatsapp_number,
    data.name,
    data.address || '',
    data.area_name || '',
    data.pincode || '',
    data.landmark || '',
    data.lat ?? null,
    data.lng ?? null,
    data.preferred_lang || 'en',
    now,
    now
  );
}

export function seedInitialData(): void {
  const agentCount = (db.prepare('SELECT COUNT(*) AS cnt FROM delivery_agents').get() as { cnt: number }).cnt;
  if (agentCount === 0) {
    const insertAgent = db.prepare(`
      INSERT INTO delivery_agents (name, phone, pin_code_auth, areas, pincodes, hub_lat, hub_lng, active, vehicle_info)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const agents = [
      ['Arjun Kumar', '+919845011101', '1234', JSON.stringify(['Indiranagar', 'Marathahalli']), JSON.stringify(['560038', '560037']), 12.9784, 77.6408, 1, 'Tata Ace · TN-29-AB-4412'],
      ['Karthik Reddy', '+919845011102', '1234', JSON.stringify(['Koramangala', 'HSR Layout', 'BTM Layout']), JSON.stringify(['560034', '560102', '560076']), 12.9352, 77.6245, 1, 'Piaggio Ape · TN-29-CD-8821'],
      ['Suresh Gowda', '+919845011103', '1234', JSON.stringify(['Whitefield', 'Marathahalli']), JSON.stringify(['560066', '560037']), 12.9698, 77.7500, 1, 'Bolero Pickup · TN-29-EF-2091'],
      ['Manoj Nair', '+919845011104', '1234', JSON.stringify(['Jayanagar', 'JP Nagar']), JSON.stringify(['560041', '560078']), 12.9299, 77.5824, 1, 'E-Rickshaw · TN-29-GH-7734'],
      ['Deepak Sharma', '+919845011105', '1234', JSON.stringify(['Malleshwaram', 'Hebbal']), JSON.stringify(['560003', '560024']), 13.0031, 77.5643, 1, 'Tata Ace · TN-29-JK-1190'],
    ];

    db.exec('BEGIN');
    for (const a of agents) {
      insertAgent.run(...a);
    }
    db.exec('COMMIT');
  }

  const orderCount = (db.prepare('SELECT COUNT(*) AS cnt FROM orders').get() as { cnt: number }).cnt;
  if (orderCount === 0) {
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

    const insertOrder = db.prepare(`
      INSERT INTO orders (
        order_code, order_type, whatsapp_number, contact_phone, customer_name,
        can_size, can_count, festival_name, people_count,
        address, area_name, pincode, landmark, lat, lng,
        preferred_date, preferred_time, status, assigned_agent_id, assignment_method,
        booked_at, updated_at, delivered_at,
        unit_price, total_amount, payment_mode, payment_status, invoice_number
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const now = Date.now();
    const samples: Array<[string, string, string, string, string, string, number, string | null, number | null, string, string, string, string, number, number, string, string, string, number | null, string | null, string, string, string | null, string, string]> = [
      ['AQ-100001', 'home', '+919900112233', '+919900112233', 'Priya Menon', '20L Can', 3, null, null, '42, 12th Main, HAL 2nd Stage', 'Indiranagar', '560038', 'Near CMH Metro', 12.9784, 77.6408, today, '09:00 AM - 11:00 AM', 'out_for_delivery', 1, 'pincode', new Date(now - 7200000).toISOString(), new Date(now - 1800000).toISOString(), null, 'upi', 'paid'],
      ['AQ-100002', 'commercial', '+919900223344', '+919845998877', 'Ramesh Iyer', '20L Can', 25, 'Sri Lakshmi Tech Park', 180, '4th Block, Main Road', 'Koramangala', '560034', 'Opposite Sony Signal', 12.9352, 77.6245, today, '07:00 AM - 09:00 AM', 'in_transit', 2, 'area', new Date(now - 10800000).toISOString(), new Date(now - 2400000).toISOString(), null, 'upi', 'paid'],
      ['AQ-100003', 'home', '+919900334455', '+919900334455', 'Ananya Rao', '20L Can', 2, null, null, 'Flat 404, Prestige Shantiniketan', 'Whitefield', '560066', 'Near ITPL Main Gate', 12.9698, 77.7500, today, '11:00 AM - 01:00 PM', 'order_made', null, null, new Date(now - 3600000).toISOString(), new Date(now - 3600000).toISOString(), null, 'cod', 'pending'],
      ['AQ-100004', 'home', '+919900445566', '+919900445566', 'Vikram Desai', '10L Can', 4, null, null, '18, 9th Cross, 4th Block', 'Jayanagar', '560041', 'Near Cool Joint', 12.9299, 77.5824, today, '02:00 PM - 04:00 PM', 'picked', 4, 'distance', new Date(now - 5400000).toISOString(), new Date(now - 900000).toISOString(), null, 'wallet', 'paid'],
      ['AQ-100005', 'commercial', '+919900556677', '+919900556677', 'Lakshmi Narayanan', '20L Can', 40, 'Kaveri Grand Hotel & Banquets', 350, '8th Cross, Sampige Road', 'Malleshwaram', '560003', 'Next to Mantri Mall', 13.0031, 77.5643, tomorrow, '06:00 AM - 08:00 AM', 'order_made', null, null, new Date(now - 1800000).toISOString(), new Date(now - 1800000).toISOString(), null, 'credit', 'pending'],
      ['AQ-100006', 'home', '+919900667788', '+919900667788', 'Sneha Kapoor', '5L Jar', 5, null, null, 'Sector 2, 27th Main Road', 'HSR Layout', '560102', 'Behind BDA Complex', 12.9121, 77.6446, today, '04:00 PM - 06:00 PM', 'order_made', null, null, new Date(now - 1200000).toISOString(), new Date(now - 1200000).toISOString(), null, 'cod', 'pending'],
      ['AQ-100007', 'home', '+919900778899', '+919900778899', 'Harish Patel', '20L Can', 2, null, null, '210, 2nd Stage, Outer Ring Road', 'BTM Layout', '560076', 'Near Udupi Garden', 12.9166, 77.6101, yesterday, '09:00 AM - 11:00 AM', 'delivered', 2, 'manual', new Date(now - 90000000).toISOString(), new Date(now - 82000000).toISOString(), new Date(now - 82000000).toISOString(), 'cod', 'paid'],
      ['AQ-100008', 'commercial', '+919900889900', '+919900889900', 'Meera Krishnan', '1L Case (12)', 3, 'Palm Dental Clinic', 25, 'Villa 14, Palm Meadows', 'Marathahalli', '560037', 'Near Innovative Multiplex', 12.9591, 77.6974, today, '11:00 AM - 01:00 PM', 'picked', 1, 'area', new Date(now - 4500000).toISOString(), new Date(now - 1500000).toISOString(), null, 'upi', 'paid'],
    ];

    db.exec('BEGIN');
    for (const row of samples) {
      const unitPrice = getCanUnitPrice(row[5]);
      const total = unitPrice * row[6];
      const inv = generateInvoiceNumber(row[0]);
      insertOrder.run(...row.slice(0, 23), unitPrice, total, row[23], row[24], inv);
    }
    db.exec('COMMIT');

    db.prepare(`
      INSERT INTO customer_alerts (whatsapp_number, customer_name, order_code, message, status, created_at)
      VALUES (?, ?, ?, ?, 'open', ?)
    `).run(
      '+919900223344',
      'Ramesh Iyer',
      'AQ-100002',
      'Can you also bring 2 extra dispenser pumps for our housewarming ceremony?',
      new Date(now - 2000000).toISOString()
    );
  }

  // Seed Shakthi Waters Customers (Can Ledger, Deposit, Wallet, Reorder Cadence)
  const customerCount = (db.prepare('SELECT COUNT(*) AS cnt FROM customers').get() as { cnt: number }).cnt;
  if (customerCount === 0) {
    const now = Date.now();
    const insertCust = db.prepare(`
      INSERT INTO customers (
        whatsapp_number, name, address, area_name, pincode, landmark, lat, lng,
        wallet_balance, credit_due, cans_delivered_total, cans_returned_total, cans_held, deposit_amount,
        avg_reorder_days, last_order_at, preferred_lang, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const custs = [
      ['+919900112233', 'Priya Menon', '42, 12th Main, HAL 2nd Stage', 'Indiranagar', '560038', 'Near CMH Metro', 12.9784, 77.6408, 450, 0, 28, 25, 3, 600, 3, new Date(now - 2 * 86400000).toISOString(), 'en'],
      ['+919900223344', 'Ramesh Iyer', 'Sri Lakshmi Kalyana Mantapa, 4th Block', 'Koramangala', '560034', 'Opposite Sony Signal', 12.9352, 77.6245, 1200, 0, 52, 44, 8, 1500, 5, new Date(now - 1 * 86400000).toISOString(), 'ta'],
      ['+919900334455', 'Ananya Rao', 'Flat 404, Prestige Shantiniketan', 'Whitefield', '560066', 'Near ITPL Main Gate', 12.9698, 77.7500, 0, 180, 14, 12, 2, 400, 4, new Date(now - 5 * 86400000).toISOString(), 'en'],
      ['+919900445566', 'Vikram Desai', '18, 9th Cross, 4th Block', 'Jayanagar', '560041', 'Near Cool Joint', 12.9299, 77.5824, 720, 0, 34, 28, 6, 1000, 3, new Date(now - 4 * 86400000).toISOString(), 'en'],
      ['+919900556677', 'Lakshmi Narayanan', 'Sri Ganesha Temple Road, 8th Cross', 'Malleshwaram', '560003', 'Next to Mantri Mall', 13.0031, 77.5643, 300, 1800, 80, 72, 8, 2000, 7, new Date(now - 12 * 86400000).toISOString(), 'ta'],
      ['+919900667788', 'Sneha Kapoor', 'Sector 2, 27th Main Road', 'HSR Layout', '560102', 'Behind BDA Complex', 12.9121, 77.6446, 250, 0, 19, 17, 2, 400, 4, new Date(now - 4 * 86400000).toISOString(), 'en'],
      ['+919900778899', 'Harish Patel', '210, 2nd Stage, Outer Ring Road', 'BTM Layout', '560076', 'Near Udupi Garden', 12.9166, 77.6101, 0, 90, 22, 20, 2, 400, 3, new Date(now - 11 * 86400000).toISOString(), 'en'],
    ];

    db.exec('BEGIN');
    for (const c of custs) {
      insertCust.run(...c, new Date(now - 30 * 86400000).toISOString());
    }
    db.exec('COMMIT');
  }

  // Seed Subscriptions
  const subCount = (db.prepare('SELECT COUNT(*) AS cnt FROM subscriptions').get() as { cnt: number }).cnt;
  if (subCount === 0) {
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();
    const insertSub = db.prepare(`
      INSERT INTO subscriptions (whatsapp_number, customer_name, can_size, can_count, frequency, preferred_time, address, area_name, pincode, landmark, payment_mode, active, next_delivery_date, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    insertSub.run('+919900112233', 'Priya Menon', '20L Can', 2, 'alternate', '09:00 AM - 11:00 AM', '42, 12th Main, HAL 2nd Stage', 'Indiranagar', '560038', 'Near CMH Metro', 'wallet', tomorrow, nowIso);
    insertSub.run('+919900445566', 'Vikram Desai', '10L Can', 3, 'weekly', '07:00 AM - 09:00 AM', '18, 9th Cross, 4th Block', 'Jayanagar', '560041', 'Near Cool Joint', 'wallet', tomorrow, nowIso);
    insertSub.run('+919900223344', 'Ramesh Iyer', '20L Can', 4, 'daily', '07:00 AM - 09:00 AM', 'Sri Lakshmi Kalyana Mantapa, 4th Block', 'Koramangala', '560034', 'Opposite Sony Signal', 'upi', tomorrow, nowIso);
  }

  // Seed Field Leads
  const leadCount = (db.prepare('SELECT COUNT(*) AS cnt FROM leads').get() as { cnt: number }).cnt;
  if (leadCount === 0) {
    const nowIso = new Date().toISOString();
    const insertLead = db.prepare(`
      INSERT INTO leads (name, phone, area_name, pincode, address, lat, lng, source, status, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'field_agent', ?, ?, ?)
    `);
    insertLead.run('Saravanan Textiles', '+919842201011', 'Indiranagar', '560038', '100 Feet Road, Near Metro', 12.9781, 77.6412, 'new', 'Needs 10 cans daily for showroom staff', nowIso);
    insertLead.run('Green Leaf Bakery', '+919842201022', 'Koramangala', '560034', '80 Feet Road, 6th Block', 12.9360, 77.6251, 'invited', 'WhatsApp invite sent by field rep', nowIso);
    insertLead.run('Kaveri Clinic', '+919842201033', 'Whitefield', '560066', 'Main Road, Hope Farm', 12.9712, 77.7485, 'new', 'Interested in monthly wallet subscription', nowIso);
  }

  // Seed Payment Transactions
  const txCount = (db.prepare('SELECT COUNT(*) AS cnt FROM payment_transactions').get() as { cnt: number }).cnt;
  if (txCount === 0) {
    const nowIso = new Date().toISOString();
    const insertTx = db.prepare(`
      INSERT INTO payment_transactions (order_code, whatsapp_number, customer_name, amount, payment_mode, tx_type, status, collected_by_agent_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertTx.run('AQ-100001', '+919900112233', 'Priya Menon', 135, 'upi', 'order_payment', 'paid', null, nowIso);
    insertTx.run('AQ-100002', '+919900223344', 'Ramesh Iyer', 1125, 'upi', 'order_payment', 'paid', null, nowIso);
    insertTx.run('AQ-100004', '+919900445566', 'Vikram Desai', 120, 'wallet', 'order_payment', 'paid', null, nowIso);
    insertTx.run('AQ-100007', '+919900778899', 'Harish Patel', 90, 'cod', 'order_payment', 'paid', 2, nowIso);
    insertTx.run('AQ-100008', '+919900889900', 'Meera Krishnan', 360, 'upi', 'order_payment', 'paid', null, nowIso);
    insertTx.run(null, '+919900112233', 'Priya Menon', 500, 'upi', 'wallet_topup', 'paid', null, nowIso);
  }
}

export function bulkSeedOrders(count: number): { inserted: number; durationMs: number; totalOrders: number } {
  const start = performance.now();
  const maxRow = db.prepare('SELECT COALESCE(MAX(id), 0) AS maxId FROM orders').get() as { maxId: number };
  let nextNum = 100001 + Number(maxRow.maxId);

  const canSizes = ['20L Can', '10L Can', '5L Jar', '1L Case (12)'];
  const statuses = ['order_made', 'picked', 'in_transit', 'out_for_delivery', 'delivered'];
  const slots = ['07:00 AM - 09:00 AM', '09:00 AM - 11:00 AM', '11:00 AM - 01:00 PM', '02:00 PM - 04:00 PM', '04:00 PM - 06:00 PM'];
  const names = ['Aarav', 'Diya', 'Rohan', 'Kavya', 'Siddharth', 'Neha', 'Aditya', 'Pooja', 'Nikhil', 'Shreya'];
  const commercials = ['Tech Park Office', 'City Hospital', 'Grand Hotel', 'Textile Showroom', 'College Hostel'];
  const methods = ['pincode', 'area', 'distance', 'manual'];
  const payModes = ['upi', 'cod', 'wallet', 'credit'];

  const insert = db.prepare(`
    INSERT INTO orders (
      order_code, order_type, whatsapp_number, contact_phone, customer_name,
      can_size, can_count, festival_name, people_count,
      address, area_name, pincode, landmark, lat, lng,
      preferred_date, preferred_time, status, assigned_agent_id, assignment_method,
      booked_at, updated_at, delivered_at,
      unit_price, total_amount, payment_mode, payment_status, invoice_number
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const now = Date.now();
  db.exec('BEGIN');
  for (let i = 0; i < count; i++) {
    const loc = SERVICE_LOCATIONS[i % SERVICE_LOCATIONS.length];
    const isCommercial = i % 5 === 0;
    const status = statuses[i % statuses.length];
    const agentId = status === 'order_made' && i % 3 === 0 ? null : ((i % 5) + 1);
    const bookedMs = now - i * 45000;
    const bookedIso = new Date(bookedMs).toISOString();
    const prefDate = new Date(bookedMs + (i % 3) * 86400000).toISOString().slice(0, 10);
    const phone = `+9198${String(10000000 + (i % 89999999)).slice(0, 8)}`;
    const size = canSizes[i % canSizes.length];
    const cnt = isCommercial ? 15 + (i % 45) : 1 + (i % 6);
    const unitPrice = getCanUnitPrice(size);
    const code = `AQ-${nextNum++}`;
    const payMode = payModes[i % payModes.length];

    insert.run(
      code,
      isCommercial ? 'commercial' : 'home',
      phone,
      phone,
      `${names[i % names.length]} Customer ${(i % 900) + 100}`,
      size,
      cnt,
      isCommercial ? commercials[i % commercials.length] : null,
      isCommercial ? 50 + (i % 250) : null,
      `#${(i % 400) + 1}, Main Road, ${loc.area}`,
      loc.area,
      loc.pincode,
      `Near ${loc.area} Park`,
      loc.lat,
      loc.lng,
      prefDate,
      slots[i % slots.length],
      status,
      agentId,
      agentId ? methods[i % methods.length] : null,
      bookedIso,
      bookedIso,
      status === 'delivered' ? bookedIso : null,
      unitPrice,
      unitPrice * cnt,
      payMode,
      payMode === 'upi' || payMode === 'wallet' || status === 'delivered' ? 'paid' : 'pending',
      generateInvoiceNumber(code)
    );
  }
  db.exec('COMMIT');

  const totalOrders = (db.prepare('SELECT COUNT(*) AS cnt FROM orders').get() as { cnt: number }).cnt;
  return {
    inserted: count,
    durationMs: Math.round(performance.now() - start),
    totalOrders,
  };
}
