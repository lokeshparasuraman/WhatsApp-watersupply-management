# Waters — Drinking Water Booking, Dispatch & Delivery Platform

A full-stack web application for managing bottled drinking water and 20L jar supply businesses. It combines a public customer storefront, a WhatsApp booking bot integration, a private admin console, and a mobile-friendly delivery partner portal—all synced in real time over SignalR.

---

## Features at a Glance

- **Public Storefront (`/`)**: Clean, responsive product catalog for 20L jars, 10L/5L containers, and bottle packs with real-time pincode auto-fill (via India Post), order bag checkout, live order tracking, auto-refill subscriptions, and commercial inquiry capture.
- **Private Admin Console (`/admin`)**:
  - **Encrypted Auth**: URL-only access with PBKDF2-SHA512 password hashing, AES-256-GCM encrypted usernames, and HMAC-SHA256 blind-index lookup.
  - **Orders Management**: Handles website, WhatsApp, phone, and subscription orders together with strict `Unassigned` / `Assigned` tab separation, manual assignment, and reassignment.
  - **Distance-Based Scheduling & Routes**: Configurable depot starting point, Nearest-Neighbor + 2-Opt route optimization, polar-angle sweep scheduling, and proximity cluster dispatch.
  - **Delivery Partners**: Add partners with optional initial password login (admins cannot reset partner passwords; partners can sign in with WhatsApp OTP or their own password) and browse partner stops via a clean dropdown list.
  - **Inventory & Suppliers**: Tracks filled jars, empty returns, damaged stock, committed active orders, batch/expiry details, supplier purchase orders (`PO`), and Goods Receipt Notes (`GRN`).
  - **Finance & Operations**: Tracks day/month/year revenue, estimated profit, daily expenses, empty can ledger, service zones, and CSV exports.
- **Delivery Partner Portal (`/delivery`)**: Mobile-optimized dashboard with OTP or password sign-in, assigned stop list, map navigation links, delivery status updates, empty can return logging, and COD cash collection.
- **Real-Time Sync**: SignalR WebSockets (`/hubs/waters`) push order, stock, alert, and assignment changes immediately across connected clients.
- **Light & Dark Themes**: Follows system preference by default with a manual toggle across all views.

---

## Tech Stack

| Layer | Technology | Location |
|---|---|---|
| **Frontend** | React 19, TypeScript, Vite | `client/` |
| **Backend** | ASP.NET Core 8 Web API | `server/Waters.Api/` |
| **Database** | PostgreSQL (`Npgsql`) | Normalized schema auto-initialized on startup |
| **Real-Time** | SignalR WebSockets | `/hubs/waters` |
| **Messaging** | BhashSMS WhatsApp Business API | Webhook + outbound notifications/OTP |
| **Caching & Async** | `IMemoryCache` + bounded `Channel` worker | `PerformanceServices.cs` |

---

## Project Structure

```text
├── client/                     # React + TypeScript + Vite frontend
│   ├── public/products/        # Product photography
│   └── src/
│       ├── components/         # Landing page, Admin console, Delivery portal, modals
│       ├── hooks/              # Theme & scroll-lock hooks
│       ├── api.ts              # Typed API client & pincode lookup helper
│       ├── index.css           # Shared design system, admin & delivery styles
│       └── landing.css         # Public storefront styles
├── server/Waters.Api/          # ASP.NET Core 8 backend
│   ├── Controllers/            # REST endpoints (orders, agents, stock, auth, routes, etc.)
│   ├── Data/                   # PostgreSQL schema initializer & repositories
│   ├── Hubs/                   # SignalR hub
│   └── Services/               # Route optimizer, WhatsApp service, security, background queue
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
DEMO_AGENT_NAME=Demo Partner
```

> **Note:** On the very first visit to `/admin`, you will be prompted to create your admin account credentials. No default admin password is hardcoded.

---

## Running Locally

### 1. Install dependencies
```powershell
npm install
npm --prefix client install
```

### 2. Start backend + frontend together
```powershell
npm run dev
```

| Service | URL |
|---|---|
| Public Storefront | `http://localhost:5000` |
| Admin Console | `http://localhost:5000/admin` |
| Delivery Partner Portal | `http://localhost:5000/delivery` |
| API Health Check | `http://localhost:4000/api/health` |
| SignalR Hub | `/hubs/waters` |

### Run separately
```powershell
# Terminal 1 — Backend API (port 4000)
dotnet run --project server/Waters.Api/Waters.Api.csproj --no-launch-profile

# Terminal 2 — Frontend dev server (port 5000)
npm --prefix client run dev
```

---

## Building & Linux Deployment

### Production build
```powershell
npm run build
npm start
```

The backend binds to `0.0.0.0:4000` (or `$PORT`), serves the compiled frontend with Brotli/Gzip compression and immutable asset caching, handles SPA fallback routing, and trusts reverse-proxy `X-Forwarded-*` headers.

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

## Security Highlights

- Admin username stored encrypted (AES-256-GCM) with HMAC-SHA256 blind indexing for lookup.
- Passwords hashed with PBKDF2-SHA512 (`120,000` iterations).
- Delivery partner passwords cannot be viewed or reset by admins.
- OTP codes hashed with HMAC-SHA256 with lockout protection.
- Expiring session tokens, strict CORS allowlist, security headers, and audit logging.
