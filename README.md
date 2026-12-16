# Waters — Water Can Supply Automation Platform

A real-time water can supply, dispatch, inventory, and delivery management platform built with **ASP.NET Core 8**, **PostgreSQL**, **SignalR WebSockets**, and **React + TypeScript + Vite**.

---

## Tech Stack

- **Backend:** ASP.NET Core 8 (`server/Waters.Api`), Npgsql (`PostgreSQL`), SignalR (`/hubs/waters`)
- **Frontend:** React 19, TypeScript, Vite (`client/`), Lucide icons, `@microsoft/signalr`
- **Security:** HMAC-SHA256 OTP hashing with 5-attempt lockout, SHA-256 expiring session tokens (7 days), TLS-enforced remote PostgreSQL, rate limiting (`global` + `auth`), strict CORS, security headers, and `audit_logs`

---

## Prerequisites

- [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0)
- [Node.js 20+](https://nodejs.org/)
- A **PostgreSQL** database (local or hosted such as Neon / Supabase)

---

## Configuration (`.env`)

All environment configuration lives in a single **`.env`** file at the project root (gitignored).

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

### 1. Install Frontend Dependencies (first time)
```powershell
npm install
npm --prefix client install
```

### 2. Run Both Backend & Frontend Together
```powershell
npm run dev
```
- **Owner Dashboard (PC):** `http://localhost:5000`
- **Delivery Portal (PC):** `http://localhost:5000/delivery`
- **Mobile (same Wi-Fi / LAN):** `http://<YOUR_PC_LAN_IP>:5000` and `http://<YOUR_PC_LAN_IP>:5000/delivery`
- **API Health Check:** `http://localhost:4000/api/health`
- **SignalR Hub:** `/hubs/waters`

### Run Separately (Two Terminals)
```powershell
# Terminal 1 — .NET Backend (port 4000)
dotnet run --project server/Waters.Api/Waters.Api.csproj --no-launch-profile

# Terminal 2 — Vite Frontend (port 5000, LAN-hosted)
npm --prefix client run dev
```

### Production Build
```powershell
npm run build
npm start
```

---

## Website Usage Guide

### 1. Orders (Owner Command Center)
- **Filter Tabs:** Switch between `Active Now`, `All Orders`, `Home`, `Commercial`, `Unassigned`, and `Cancelled`.
- **+ Phone Order:** Book walk-in or phone-call orders with strict `+91` 10-digit mobile validation, can size, quantity, payment mode (`COD`, `UPI`, `Wallet`, `Credit`), address, and delivery slot.
- **Smart Auto-Assignment:** Bulk-assign unassigned orders by **Nearest Distance**, **Pincode Match**, or **Area Name Match**, or assign individually via the **Assign** modal.
- **Order Actions:** Update order status (`Order Made → Picked → In Transit → Out for Delivery → Delivered`), edit order details, cancel with reason, or delete orders. All changes sync live via SignalR.

### 2. Revenue
- View **Today**, **This Month**, and **This Year** revenue totals alongside **Paid vs Pending** collections.
- Switch chart/table breakdowns between **Per Day**, **Per Month**, and **Per Year**.

### 3. Stock & Suppliers
- **Products & Stock:** Add water cans, jars, bottle cases, or accessories with SKU, category, unit, opening quantity, reorder alert threshold, and unit cost. Use `+25` / `-10` for quick stock adjustments, edit or delete products, and audit the **Recent Stock Movements** ledger.
- **Suppliers:** Register water plants/vendors with 10-digit mobile numbers, edit or delete suppliers, view total POs and spend, or click **Purchase** to start a purchase order for that supplier.
- **Supplier Orders (Purchase Orders):** Select a supplier and product, set quantity, unit cost, and expected delivery date to create a `PO-10001+` order. Mark orders **In Transit** or **Receive Stock** — receiving a PO atomically increments your product stock and records a restock movement.

### 4. Routes & AI
- **Cluster Dispatch:** Group active orders by proximity radius (`2–8 km`) or area/pincode and batch-assign an entire cluster to a delivery partner.
- **Route & ETA Planner:** Optimize daily stop sequences per delivery partner and optionally broadcast ETAs via WhatsApp.
- **Demand & Reminders:** View tomorrow's area-wise can demand forecast, recommended vehicles, proactive low-water reorder reminders, and churn alerts.

### 5. Ledger & CRM
- **Can & Deposit Ledger:** Track customer cans held, security deposits, prepaid wallet balances, and credit dues; record empty can returns and wallet top-ups.
- **Daily Reconciliation:** Compare UPI, COD cash, wallet collections, and pending receivables with transaction history.
- **Subscriptions:** Pause/resume recurring daily, alternate-day, or weekly deliveries and generate due orders.
- **Field Leads CRM:** Capture new shop/residential leads (10-digit mobile), send WhatsApp onboarding invites, and convert leads into customers.

### 6. Delivery Portal (`/delivery`)
- Dedicated mobile-friendly portal for delivery partners.
- **Sign In:** Enter registered 10-digit mobile number → verify 6-digit OTP (if `DEMO_LOGIN_ENABLED=true`, use phone `9999999999` and OTP `123456`).
- **Managing Stops:** Filter by `Pending`, `All Stops`, or `Delivered`. Tap any order card to open **Google Maps** or **Apple Maps** navigation, advance delivery status, record **empty cans returned** and **COD cash collected**, or log a failed delivery reason.

### 7. Alerts
- View open customer support queries submitted via WhatsApp, reply directly to the customer, and review resolved history.

### 8. Light & Dark Mode
- Defaults automatically to your device's system theme (`Light` or `Dark`).
- **Desktop:** Click the subtle `Sun` / `Moon` icon inside the top navigation menu.
- **Mobile:** Open the menu (`≡`) and tap **Switch to Light Mode / Dark Mode** under **Appearance**.
