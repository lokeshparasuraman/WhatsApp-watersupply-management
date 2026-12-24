# Waters — Water Can Supply & Dispatch Platform

A real-time water can booking, delivery dispatch, closed-loop depot stock, supplier procurement, and revenue/profit tracking platform designed for bottled water & 20L jar distributors.

---

## What It Uses

| Layer | Technology | What It Does |
|---|---|---|
| **Frontend UI** | React 19 + TypeScript + Vite (`client/`) | Responsive Owner Dashboard & mobile Delivery Partner Portal with Apple-style Light/Dark UI |
| **Backend API** | ASP.NET Core 8 (`server/Waters.Api`) | REST APIs for orders, stock, suppliers, CRM, routes, alerts, and authentication |
| **Database** | PostgreSQL (`Npgsql`) on Neon/Postgres | Normalized tables for `customers`, `customer_addresses`, `orders`, `stock_items`, `suppliers`, `supplier_orders`, `stock_movements`, `payment_transactions`, `delivery_agents`, `subscriptions`, `leads`, `support_queries` |
| **Real-Time Sync** | SignalR WebSockets (`/hubs/waters`) | Instant live updates across Owner Dashboard & Delivery Portal whenever an order, stock item, or alert changes |
| **WhatsApp Bot & Alerts** | BhashSMS WhatsApp Business API | Receives customer WhatsApp bookings/queries via webhook and sends order status updates & OTPs |
| **Security** | HMAC-SHA256 OTP, SHA-256 Tokens, Rate Limiting | 5-attempt OTP lockout, 7-day expiring delivery tokens, TLS-enforced PostgreSQL, strict CORS, security headers, and `audit_logs` |

---

## How It Works (End-to-End Flow)

1. **Order Comes In:**
   - A customer books via **WhatsApp** (`POST /api/whatsapp/webhook`) or an operator enters a walk-in/call order using **+ Phone Order** in the Owner Dashboard.
   - The backend automatically creates/updates the customer in the `customers` table and stores the order in `orders` linked by `customer_id`.
2. **Real-Time Dispatch:**
   - SignalR immediately pushes `OrderChanged` to all connected browsers—no page refresh needed.
   - The owner assigns the order manually or uses **Smart Auto-Assign** (Nearest Distance, Pincode Match, or Area Match) or **Cluster Dispatch**.
3. **Delivery Partner Execution (`/delivery`):**
   - Drivers sign in with their 10-digit mobile number + 6-digit OTP.
   - Drivers open Google/Apple Maps from the stop card, update status (`Picked → In Transit → Out for Delivery → Delivered`), record **empty cans returned** and **COD cash collected**.
   - On delivery, the customer's `cans_held` ledger and payment status update automatically, and a WhatsApp confirmation is sent.
4. **Closed-Loop Depot Stock & Suppliers:**
   - Every product tracks **Filled Ready**, **Empty at Depot**, **Damaged/Leak**, **Batch No.**, and **Best Before** date.
   - **Actual Available (Our Side)** automatically subtracts active unshipped orders (`committedCans`) from your filled depot stock so you never oversell.
   - You can place **Refill Exchange** (swap empty jars for filled jars) or **New Purchase** orders with bottling plants and receive them through a **GRN (Goods Receipt Note)** with quality check.
5. **Date-Wise Revenue, Payments & Profit:**
   - Every order's **Order Date (Came)**, **Paid Date (Paid to Us)**, **Revenue**, **Cost**, and **Profit** are tracked in PostgreSQL and aggregated by **Day**, **Month**, or **Year** with CSV export.

---

## Prerequisites

- [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0)
- [Node.js 20+](https://nodejs.org/)
- A **PostgreSQL** database (Neon, Supabase, or local PostgreSQL)

---

## Configuration (`.env`)

All settings live in a single **`.env`** file at the project root (gitignored).

```env
PORT=4000

# PostgreSQL connection string (key-value or postgresql:// URI)
DATABASE_URL=postgresql://user:password@host/dbname?sslmode=require

# Security
OTP_HMAC_SECRET=replace-with-random-64-char-hex
ALLOWED_ORIGINS=http://localhost:5000,http://127.0.0.1:5000

# BhashSMS WhatsApp Business API
BHASHSMS_BASE_URL=http://bhashsms.com/api/sendmsg.php
BHASHSMS_USER=YOUR_USER
BHASHSMS_PASS=YOUR_PASS
BHASHSMS_SENDER=BUZWAP
BHASHSMS_WEBHOOK_SECRET=

# Optional BhashSMS approved template names (leave blank for free-form session text)
BHASHSMS_OTP_TEMPLATE=
BHASHSMS_ORDER_CONFIRMED_TEMPLATE=
BHASHSMS_ORDER_PICKED_TEMPLATE=
BHASHSMS_ORDER_TRANSIT_TEMPLATE=
BHASHSMS_ORDER_OUT_TEMPLATE=
BHASHSMS_ORDER_DELIVERED_TEMPLATE=
BHASHSMS_ORDER_CANCELLED_TEMPLATE=

# Optional demo delivery login for local testing (keep false in production)
DEMO_LOGIN_ENABLED=false
DEMO_AGENT_PHONE=9999999999
DEMO_AGENT_OTP=123456
DEMO_AGENT_NAME=Demo Partner
```

---

## Running Locally (PC & Mobile)

### 1. Install Dependencies (First Time)
```powershell
npm install
npm --prefix client install
```

### 2. Run Both Backend & Frontend Together
```powershell
npm run dev
```
- **Public Storefront / Landing Page (`/`):** `http://localhost:5000`
- **Owner Command Console (`/admin`):** `http://localhost:5000/admin`
- **Delivery Partner Portal (`/delivery`):** `http://localhost:5000/delivery`
- **Mobile (same Wi-Fi / LAN):** `http://<YOUR_PC_LAN_IP>:5000`, `/admin`, and `/delivery`
- **API Health Check:** `http://localhost:4000/api/health`
- **Public Catalog API:** `http://localhost:4000/api/public/catalog`
- **SignalR Hub:** `/hubs/waters`

### Run Separately (Two Terminals)
```powershell
# Terminal 1 — .NET Backend (port 4000)
dotnet run --project server/Waters.Api/Waters.Api.csproj --no-launch-profile

# Terminal 2 — Vite Frontend (port 5000, LAN-hosted)
npm --prefix client run dev
```

### Production Single-Server Build (Serves SPA + API on One Port)
```powershell
npm run build
npm start
```
In production, `Waters.Api` binds to `0.0.0.0:4000` (or `$PORT`), serves the compiled React SPA with Brotli/Gzip compression and immutable asset caching, handles `/`, `/admin`, and `/delivery` SPA routes, and trusts reverse-proxy `X-Forwarded-*` headers.

### Linux Server Deployment

#### Option A — Docker & Docker Compose (Recommended on Any Linux VPS)
```bash
cp .env.example .env
# Edit .env with your DATABASE_URL, OTP_HMAC_SECRET, and BhashSMS credentials
docker compose up -d --build
```

#### Option B — Bare-Metal Ubuntu / Debian (`systemd` + Nginx)
```bash
chmod +x deploy/linux/deploy.sh
./deploy/linux/deploy.sh
# Copy deploy/linux/nginx.conf to /etc/nginx/sites-available/waters.conf, update server_name, and reload nginx
```

---

## Website Usage Guide

### 1. Orders (Owner Command Center)
- **Filter Tabs:** Switch between `Active Now`, `All Orders`, `Home`, `Commercial`, `Unassigned`, and `Cancelled`.
- **+ Phone Order:** Book walk-in or phone-call orders with strict `+91` 10-digit mobile validation, automatic saved-address switcher (`Home`, `Office`, `Shop`, or **New Address** with custom label), can size, quantity, payment mode (`COD`, `UPI`, `Wallet`, `Credit`), and delivery slot. Returning WhatsApp customers can also pick or switch between their saved addresses right in the chat flow.
- **Smart Auto-Assignment:** Bulk-assign unassigned orders by **Nearest Distance**, **Pincode Match**, or **Area Name Match**, or assign individually via the **Assign** modal.
- **Order Actions:** Advance status (`Order Made → Picked → In Transit → Out for Delivery → Delivered`), edit details, cancel with reason, or delete orders. All changes sync live via SignalR.

### 2. Revenue
- **KPI Strip:** View **Today**, **This Month**, and **This Year** revenue alongside **Paid vs Pending** collections, **Procurement Spend**, **Est. Gross Profit**, and **Fulfillment Rate**.
- **Sales Trend (`Per Day` / `Per Month` / `Per Year`):** Shows orders, cans sold, paid revenue, estimated cost, and profit for each period, with one-click **Export CSV**.
- **Date-Wise Revenue, Payments & Profit:** Lists each order with **Order Date (Came)**, **Paid Date (Paid to Us)**, payment mode, revenue, cost, and profit.
- **Channel, SKU, Payment & Zone Breakdowns:** Compare Home vs Commercial B2B sales, top-selling jar sizes, payment methods, and highest-revenue delivery zones.

### 3. Stock & Suppliers
- **Depot KPI Strip:** Shows **Actual Available (Our Side)** (`Filled at Depot − Committed Active Orders`), **Filled at Depot** (`Total physical` including empties), **Empty at Depot**, **With Customers**, **Damaged / Leak**, **Low / Expiring**, and **Stock Value**.
- **Products & Stock:** Add products (`Returnable Jars`, `5L / Mini Jars`, `PET Bottle Cases`, `Dispensers & Pumps`) with SKU, filled qty, empty qty, plant cost, MRP, batch number, and best-before date. Use `-10 Van`, `+10 Empty`, `Leak`, or **Edit** to manage stock, and audit the **Depot Stock Movement Ledger**.
- **Supplier Orders (PO / GRN):** Create **Refill Exchange** (empty-for-filled jar swaps) or **New Purchase** POs (`PO-10001+`), mark **In Transit**, and complete **Receive (GRN)** with batch number, expiry, damaged count, empties swapped, and seal/TDS QC status.
- **Bottling Plants & Suppliers:** Register suppliers with 10-digit mobile numbers, GST, FSSAI license, and payment terms (`Net 7`, `Net 15`, `COD`).

### 4. Routes & AI
- **Cluster Dispatch:** Group active orders by proximity radius (`2–8 km`) or area/pincode and batch-assign an entire cluster to a delivery partner.
- **Route & ETA Planner:** Optimize daily stop sequences per delivery partner and optionally broadcast ETAs via WhatsApp.
- **Demand & Reminders:** View tomorrow's area-wise can demand forecast, recommended vehicles, proactive low-water reorder reminders, and churn alerts.

### 5. Ledger & CRM
- **Can & Deposit Ledger:** Track customer cans held, security deposits, prepaid wallet balances, and credit dues; record empty can returns, wallet top-ups, and manage multiple saved delivery **Addresses** (`Home`, `Office`, `Shop`, set default, or delete).
- **Daily Reconciliation:** Compare UPI, COD cash, wallet collections, and pending receivables with transaction history.
- **Subscriptions:** Pause/resume recurring daily, alternate-day, or weekly deliveries and run due orders.
- **Field Leads CRM:** Capture new shop/residential leads (10-digit mobile), send WhatsApp onboarding invites, and convert leads into customers.

### 6. Delivery Portal (`/delivery`)
- Dedicated mobile-friendly portal for delivery partners.
- **Sign In:** Enter registered 10-digit mobile number → verify 6-digit OTP (when `DEMO_LOGIN_ENABLED=true`, use phone `9999999999` and OTP `123456`).
- **Managing Stops:** Filter by `Pending`, `All Stops`, or `Delivered`. Tap any order card to open **Google Maps** or **Apple Maps** navigation, advance delivery status, record **empty cans returned** and **COD cash collected**, or log a failed delivery reason.

### 7. Alerts
- View open customer support queries submitted via WhatsApp, reply directly to the customer, and review resolved history.

### 8. Light & Dark Mode
- Defaults automatically to your device's system theme (`Light` or `Dark`).
- **Desktop:** Click the `Sun` / `Moon` icon in the top navigation bar.
- **Mobile:** Open the menu (`≡`) and tap **Switch to Light Mode / Dark Mode** under **Appearance**.
