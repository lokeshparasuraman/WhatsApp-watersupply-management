# Waters — Drinking Water Booking, Dispatch & Delivery Platform

A full-stack web application for managing bottled drinking water and 20L jar supply businesses. It combines a public customer storefront, a WhatsApp booking bot with live location pin capture, a private admin console, and a mobile-friendly delivery partner portal—all synced in real time over SignalR.

---

## Features at a Glance

- **Public Storefront (`/`)**: Clean, responsive product catalog for 20L jars, 10L/5L containers, and bottle packs with real-time pincode auto-fill (via India Post), order bag checkout, live order tracking, auto-refill subscriptions, and commercial inquiry capture.
- **WhatsApp Booking Bot**:
  - Handles guided home/commercial bookings, saved addresses, subscriptions, order tracking, cancellations, and support queries.
  - **Live GPS Location Pin Capture**: Customers can share their native WhatsApp location pin during booking (supports Cloud API nested `location`, `{ "location": { "latitude", "longitude", "name", "address" } }`, and flat `lat`/`lng` webhook payloads). Exact coordinates are saved to the order and customer profile for accurate doorstep routing.
- **Private Admin Console (`/admin`)**:
  - **Encrypted Auth**: URL-only access with PBKDF2-SHA512 password hashing, AES-256-GCM encrypted usernames, and HMAC-SHA256 blind-index lookup.
  - **Orders Management**: Manages website, WhatsApp, phone, and subscription orders together with `Active Now`, `Unassigned`, `Assigned`, `Postponed`, `All Orders`, `Home`, `Commercial`, and `Cancelled` tabs. Shows inline payment state (`Paid` / `Pending`), postponed date badges, missed-delivery reasons, and a clean one-click `Reassign` button.
  - **Manage Delivery Partners**: Accessible directly from `Delivery → Partner Access → Manage Partners`. Supports **Add**, **Edit** (`PUT /api/agents/{id}`), **Pause/Enable**, and **Delete**—while keeping partner passwords private (admins cannot view or reset them).
  - **Distance-Based Scheduling & Routes**: Configurable depot starting point, Nearest-Neighbor + 2-Opt route optimization, polar-angle sweep scheduling, and proximity cluster dispatch.
  - **Inventory & Suppliers**: Tracks filled jars, empty returns, damaged stock, committed active orders, batch/expiry details, supplier purchase orders (`PO`), and Goods Receipt Notes (`GRN`).
  - **Finance & Operations**: Tracks day/month/year revenue (cached with instant invalidation), estimated profit, daily expenses, empty can ledger, service zones, and CSV exports.
- **Delivery Partner Portal (`/delivery`)**:
  - **OTP or Password Sign-In** with strict **data isolation** (`GET /api/agents/{id}/orders` enforces Bearer token ownership so each partner only sees orders assigned to them).
  - **Interactive Route Map (`Route Map` tab & `Start Delivery Map` button)**: Powered by Leaflet + OpenStreetMap (no API key required) with automatic dark mode, live GPS (`Use My Location`), **2-Opt start-to-end distance optimization** with distance savings badge, clear `START` and `END` stop markers, `Current Order` / `Fit All` jump buttons, leg-by-leg distance timeline, and one-tap **Start Multi-Stop GPS** navigation in Google Maps.
  - **Delivery & Payment Updates**: Update order status, log empty cans returned, and switch payment status via a centered popup picker (`Paid — Cash (COD)`, `Paid — UPI`, `Pending`).
  - **Postpone / Reschedule Deliveries**: Move active or missed deliveries to a future date (`Tomorrow`, `+2 Days`, `+3 Days`, or calendar date) with an optional reason. Enforces a **one-time postpone rule** and **future-date-only validation** on both frontend and backend.
  - **Postponed Tab & Date-Wise History**: Dedicated `Postponed` tab with live count, plus a date-wise summary strip on the `Delivered` tab when **Showing All Dates** is enabled.
- **Real-Time Sync**: SignalR WebSockets (`/hubs/waters`) push order, assignment, payment, reschedule, stock, and partner updates instantaneously across all connected clients.
- **Centered Popups & Responsive Light/Dark UI**: All dropdown/action popups and modals open centered across mobile, tablet, and desktop. Follows system theme preference with a manual light/dark toggle.

---

## Tech Stack

| Layer | Technology | Location |
|---|---|---|
| **Frontend** | React 19, TypeScript, Vite, Leaflet | `client/` |
| **Backend** | ASP.NET Core 8 Web API | `server/Waters.Api/` |
| **Database** | PostgreSQL (`Npgsql`, auto-prepared statements) | Normalized schema auto-initialized on startup |
| **Real-Time** | SignalR WebSockets | `/hubs/waters` |
| **Messaging** | BhashSMS WhatsApp Business API | Webhook + outbound notifications/OTP |
| **Caching & Async** | `IMemoryCache` + bounded `Channel` worker | `PerformanceServices.cs` |

---

## Project Structure

```text
├── client/                     # React + TypeScript + Vite frontend
│   ├── public/products/        # Product photography
│   └── src/
│       ├── components/         # Landing page, Admin console, Delivery portal, RouteMapView, modals
│       ├── hooks/              # Theme & scroll-lock hooks
│       ├── api.ts              # Typed API client, auth header attachment & pincode lookup
│       ├── index.css           # Shared design system, admin, delivery & route map styles
│       └── landing.css         # Public storefront styles
├── server/Waters.Api/          # ASP.NET Core 8 backend
│   ├── Controllers/            # REST endpoints (orders, agents, whatsapp, auth, stock, routes, etc.)
│   ├── Data/                   # PostgreSQL schema initializer & repositories
│   ├── Hubs/                   # SignalR hub
│   └── Services/               # Route optimizer, ChatbotService, WhatsApp service, caching & queue
├── deploy/linux/               # Nginx config, systemd service, deploy script
├── Dockerfile
├── docker-compose.yml
├── .env.example                # Environment variable template
└── package.json                # Root dev/build/publish scripts
```

---

## Prerequisites

- [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0)
- [Node.js 20+](https://nodejs.org/)
- PostgreSQL database (local instance or hosted provider such as Neon/Supabase)

---

## Environment Configuration

Copy `.env.example` to `.env` at the project root and fill in your values (never commit `.env`):

```env
PORT=4000
DATABASE_URL=postgresql://user:password@host/dbname?sslmode=require

# Security secrets (generate strong random 64-char hex strings)
OTP_HMAC_SECRET=
ADMIN_ENCRYPTION_KEY=
ALLOWED_ORIGINS=http://localhost:5000,http://127.0.0.1:5000

# WhatsApp / BhashSMS configuration
BHASHSMS_BASE_URL=http://bhashsms.com/api/sendmsg.php
BHASHSMS_USER=
BHASHSMS_PASS=
BHASHSMS_SENDER=BUZWAP
BHASHSMS_WEBHOOK_SECRET=

# Optional approved WhatsApp templates for messages outside the 24-hour window
BHASHSMS_OTP_TEMPLATE=
BHASHSMS_ORDER_CONFIRMED_TEMPLATE=
BHASHSMS_ORDER_PICKED_TEMPLATE=
BHASHSMS_ORDER_TRANSIT_TEMPLATE=
BHASHSMS_ORDER_OUT_TEMPLATE=
BHASHSMS_ORDER_DELIVERED_TEMPLATE=
BHASHSMS_ORDER_CANCELLED_TEMPLATE=

# Local testing only (always set to false in production)
DEMO_LOGIN_ENABLED=false
DEMO_AGENT_PHONE=9999999999
DEMO_AGENT_OTP=123456
DEMO_AGENT_NAME=Karthik Nair
```

> **Note:** `.env` is read once at backend startup. Restart `npm run dev` whenever you edit `.env`. On your first visit to `/admin`, you will be prompted to create your admin credentials (no default admin password is hardcoded).

---

## Running Locally

### 1. Install dependencies
```powershell
npm install
npm --prefix client install
```

### 2. Start backend + frontend together (auto-reload enabled)
```powershell
npm run dev
```
- **Frontend**: Instant updates via Vite HMR (`http://localhost:5000`)
- **Backend**: Automatic rebuild & restart via `dotnet watch --no-hot-reload` (`http://localhost:4000`)

| Service | URL |
|---|---|
| Public Storefront | `http://localhost:5000` |
| Admin Console | `http://localhost:5000/admin` |
| Delivery Partner Portal | `http://localhost:5000/delivery` |
| API Health Check | `http://localhost:4000/api/health` |
| SignalR Hub | `/hubs/waters` |

### Run separately
```powershell
# Terminal 1 — Backend API (port 4000, auto-reloads on file changes)
dotnet watch --project server/Waters.Api/Waters.Api.csproj run --no-hot-reload --no-launch-profile

# Terminal 2 — Frontend dev server (port 5000)
npm --prefix client run dev
```

---

## Key API Endpoints

| Method & Route | Description |
|---|---|
| `GET /api/health` | Service, database & SignalR health check |
| `GET /api/public/catalog` | Cached public product catalog (`Cache-Control` enabled) |
| `GET /api/agents` | Active delivery partners with daily stats |
| `PUT /api/agents/{id}` | Edit partner name, phone, vehicle, areas & pincodes |
| `GET /api/agents/{id}/orders` | Partner-scoped orders (requires valid partner or admin Bearer token) |
| `PATCH /api/orders/{id}/status` | Update delivery status, empties returned & cash collected |
| `PATCH /api/orders/{id}/payment` | Update payment status (`paid` / `pending`) and mode (`cod` / `upi` / `wallet` / `credit`) |
| `PATCH /api/orders/{id}/reschedule` | Postpone an order to a future date (once per order, server-validated) |
| `POST /api/whatsapp/webhook` | Inbound WhatsApp messages & GPS location pins |

---

## Building & Linux Deployment

### Production build
```powershell
npm run build
npm start
```

The backend binds to `0.0.0.0:4000` (or `$PORT`), serves the compiled frontend with Brotli/Gzip compression and immutable asset caching, includes `Server-Timing` / `X-Response-Time-Ms` headers on `/api/*`, handles SPA fallback routing, and trusts reverse-proxy `X-Forwarded-*` headers.

### Option A: Docker Compose
```bash
cp .env.example .env
# Update .env with production secrets and database URL
docker compose up -d --build
```

### Option B: Ubuntu / Debian (`systemd` + Nginx)
```bash
chmod +x deploy/linux/deploy.sh
./deploy/linux/deploy.sh
```
Then copy `deploy/linux/nginx.conf` to `/etc/nginx/sites-available/waters.conf`, set your domain name, and reload Nginx.

---

## Security & Performance Highlights

- Admin username stored encrypted (AES-256-GCM) with HMAC-SHA256 blind indexing for lookup.
- Passwords hashed with PBKDF2-SHA512 (`120,000` iterations); partner passwords cannot be viewed or reset by admins.
- Delivery partner API calls enforce session-token ownership (`401` / `403`).
- OTP codes hashed with HMAC-SHA256 with lockout protection.
- Pooled PostgreSQL connections with auto-prepared statements (`MaxAutoPrepare = 25`).
- In-memory caching for stats, revenue, catalog, and zones with instant SignalR-coupled invalidation.
- Non-blocking background worker (`Channel`) for WhatsApp notifications.
