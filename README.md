<div align="center">

# Queue System

**A modern, real-time queue management system built for businesses of any size.**

Manage walk-in customers with multi-counter support, bilingual voice announcements, live displays, printed tickets with QR tracking, analytics dashboards, and 6 display layouts.

[![Built with React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)](https://react.dev)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-4-010101?logo=socket.io&logoColor=white)](https://socket.io)
[![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)](https://expressjs.com)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vite.dev)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

</div>

---

## Features

### Core Queue Management
- **Multi-counter support** — unlimited counters, each operated independently
- **Service categories** — General, Payments, Inquiries, Accounts (fully customizable)
- **Custom ticket prefixes** — `G-001`, `P-002`, `A-003` per category
- **Ticket hold/park** — put a ticket on hold and serve the next person
- **Transfer between categories** — move tickets mid-service
- **Smart routing** — auto-assign tickets to the least busy counter
- **Operator notes** — add notes to any ticket

### Display Screen (6 Layouts)
| Layout | Style |
|--------|-------|
| Classic | Counter grid with animated numbers |
| Minimal | Single large centered number |
| List | Split view: serving + full queue |
| Spotlight | Hero number + sidebar queue |
| Board | Airport departure board |
| News | TV news channel layout |

### Voice Announcements
- **Google natural voices** (Gemini) — Arabic and English, with a basic free voice as backup
- **4 languages** — English, Arabic, Urdu, French
- **5 sound themes** — Default, Bell, Chime, Ding, Dual
- **Voice test panel** — preview any language from settings

### Customer Kiosk
- Category selection with estimated wait times
- Printable tickets with QR code (thermal printer compatible)
- Real-time "people waiting" count
- Bilingual interface

### Ticket Tracking
- Scan QR code or enter the ticket's tracking code at `/track`
- Live position updates every 10 seconds
- Sound alert when your turn is near
- Status indicators: waiting, serving, served, skipped

### Analytics Dashboard
- **Daily stats** — served, waiting, skipped, avg wait/service time
- **Peak hours** — 24-hour bar chart
- **Weekly & monthly trends** — 7-day and 30-day charts
- **Busiest day of week** — all-time distribution
- **Operator performance** — tickets served & avg time per operator
- **Service time by category** — compare category efficiency
- **Wait time histogram** — distribution buckets
- **CSV export** — download full ticket history
- **PDF report** — print-ready formatted report
- **Auto-refresh** — updates every 30 seconds

### Admin & Management
- **Role-based access, enforced by the server** — admin, operator and screen sign-ins
- **Passwords in server environment variables** — never in the code or the browser
- **Category management** — add, edit, delete, set prefixes and colors
- **Counter management** — add, rename, delete counters
- **Audit log** — every action logged with timestamp, actor, details
- **Shift management** — auto clock-in/out tracking
- **Multi-branch support** — add and switch between locations
- **Webhook notifications** — POST to external URLs on queue events
- **Session persistence** — operators stay logged in on page refresh

### Customization
- **Light / Dark theme** — system-wide toggle
- **10 accent colors + custom hex** — change the primary color
- **4 animated backgrounds** — Particles, Waves, Gradient, Aurora
- **Custom CSS injection** — full control for advanced styling
- **Custom logo** — URL-based branding on display and kiosk
- **Digital signage** — rotate images/videos on display screen
- **Scrolling announcements** — custom messages on display banner
- **Floor map** — visual counter layout overlay
- **Multi-language UI** — English, Arabic, Urdu, French interface

### Technical
- **Real-time sync** — Socket.IO WebSockets across all devices
- **REST API** — full API for third-party integration
- **Weather widget** — live temperature on display (Open-Meteo, no API key)
- **Android fullscreen** — wake lock + fullscreen API support
- **Thermal printer support** — 80mm receipt-optimized print layout

---

## Quick Start

```bash
# Clone
git clone https://github.com/krispx2811/Queue-System.git
cd Queue-System

# Install
npm install

# Configure
cp .env.example .env
# Edit .env: passwords, SESSION_SECRET and your Supabase credentials

# Run schema once in Supabase SQL Editor (server/schema.sql)

# Run (starts both server + frontend)
npm run dev
```

Open [http://localhost:5173](http://localhost:5173)

---

## Deploy to Render (Free)

One-click deploy from GitHub:

1. Sign up at [render.com](https://render.com)
2. **New** → **Web Service** → connect your GitHub repo
3. Render auto-detects `render.yaml`
4. Add environment variables under "Environment":
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_KEY`
   - `ADMIN_PASSWORD`, `OPERATOR_PASSWORD` and optionally `SCREEN_PASSWORD`, `KIOSK_PASSWORD` (10+ characters, all different)
   - `SESSION_SECRET` (32+ random characters)
   - `NODE_ENV` = `production`
   - `KIOSK_REQUIRE_LOGIN` = `true` (recommended: only your kiosk can issue tickets)
   - `TZ` (your time zone, e.g. `Asia/Muscat`)
   - `GEMINI_API_KEY` (optional, for the natural voice; free from Google AI Studio)
5. Click **Create Web Service** — done in ~3 minutes

**Prevent spin-down:** Render free tier sleeps after 15 min idle. Set up a free monitor at [uptimerobot.com](https://uptimerobot.com) to ping `https://your-app.onrender.com/api/status` every 5 minutes.

---

## Architecture

```
queue-system/
  server/
    index.js          Express + Socket.IO server (port 3210)
    config.js         Environment variables and startup checks
    auth.js           Passwords, sessions, tracking codes
    validate.js       Input validation
    store.js          Queue logic
    persistence.js    Supabase / JSON loading and saving
    webhooks.js       Outgoing webhooks
    tts.js            Google natural voice
    license.js        Signed licenses (optional)
  test/               Automated tests (npm test)
  src/
    context/          Socket.IO React context
    components/       Shared UI components
    hooks/            Voice, formatting hooks
    pages/
      Landing/        Home page with live stats
      Dashboard/      Full overview with inline controls
      Admin/          Operator panel + admin settings
      Display/        TV/monitor screen (6 layouts)
      Kiosk/          Customer self-service
      Track/          Ticket position tracking
    utils/            i18n, CSV, sounds, formatters
```

## REST API

| Method | Endpoint | Who | Description |
|--------|----------|-----|-------------|
| `POST` | `/api/login` | anyone | Sign in `{ password }`, sets a session cookie |
| `POST` | `/api/logout` | signed in | Sign out |
| `GET` | `/api/status` | anyone | Health check and totals |
| `GET` | `/api/ticket/:code` | anyone | Position lookup by tracking code |
| `POST` | `/api/ticket` | anyone (rate limited) | Create ticket `{ categoryId }` |
| `GET` | `/api/tickets` | operator | All tickets |
| `GET` | `/api/analytics` | admin | Full analytics data |
| `GET` | `/api/audit` | admin | Audit log |
| `POST` | `/api/tts` | screen | Voice audio `{ texts, lang }` |

Base URL: `http://localhost:3210`

## WebSocket Events

<details>
<summary>Click to expand all events</summary>

**Ticket Operations**
- `ticket:take` — issue new ticket
- `ticket:call` — call next for a counter
- `ticket:recall` — recall current ticket
- `ticket:skip` — skip current ticket
- `ticket:complete` — mark as served
- `ticket:hold` — put on hold
- `ticket:unhold` — resume held ticket
- `ticket:transfer` — transfer to another category
- `ticket:note` — add/edit note

**Counter Operations**
- `counter:register` — join a counter
- `counter:toggle` — open/close
- `counter:leave` — operator leaves a counter
- `counter:update` — rename, set categories (admin)
- `counter:add` — create new counter
- `counter:delete` — remove counter

**Admin Operations**
- `admin:reset` — clear all tickets
- `admin:announcement` — add/remove announcements
- `admin:analytics` — get today's analytics
- `admin:advancedAnalytics` — weekly trends, operator stats
- `admin:monthlyAnalytics` — 30-day trends, histogram
- `admin:export` — export ticket data

**Settings**
- `settings:update` — update any setting

</details>

## Configuration

Appearance, voice and queue settings are in the Admin panel. Passwords and keys are environment variables, listed in [.env.example](.env.example).

### Sign-ins

| Role | Used by | Can do | Lasts |
|------|---------|--------|-------|
| admin | Managers | Everything | 12 hours |
| operator | Reception, nurses, doctors | Call and move patients | 12 hours |
| kiosk | Ticket kiosks | Take tickets (sees no names) | Until signed out or the kiosk password changes |
| screen | TVs | View the queue, play voice | Until signed out or the screen password changes |
| *(none)* | Patients | Track with their own code; take a ticket unless `KIOSK_REQUIRE_LOGIN=true` | |

Each TV needs to be signed in once at `/display`.

### Deploying updates

Deploy outside clinic hours. The old server runs briefly next to the new one; the old one hands over without overwriting data, but changes made in those few seconds can be lost.

Keep patient wifi on a different internet address from staff if you can.

### Keeping a free Supabase project awake

Run [server/migrations/001-keep-alive.sql](server/migrations/001-keep-alive.sql) once. The server then updates one row every 6 hours. It only works while the server itself is running.

### Voice

Set `GEMINI_API_KEY` (free, from Google AI Studio). Each number and room name is recorded once and reused. Run [server/migrations/003-voice-clips.sql](server/migrations/003-voice-clips.sql) once so recordings survive restarts. On the free tier Google may use the sentences to improve its products; they contain visit type, number and room, never names.

### Patient privacy

Patient names are sent only to signed-in staff and screens. Use HTTPS so sign-ins and names are encrypted in transit. If staff type names and your TVs are in a public area, choose a display layout that does not show them.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19, Vite 8, Framer Motion |
| Backend | Express 5, Socket.IO 4 |
| Voice | Gemini text-to-speech, with a basic fallback |
| State | In-memory + JSON file persistence |
| Routing | React Router 7 |
| QR Codes | qrcode.react |
| Weather | Open-Meteo API (free, no key) |

## Browser Support

- Chrome / Edge (desktop + Android)
- Safari (desktop + iOS)
- Firefox

## License

MIT

---

<div align="center">
  <sub>Built for real-world queue management. No cloud dependencies. No subscriptions. Just run it.</sub>
</div>
