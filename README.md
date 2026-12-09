# MVUAC 2026 Electronic Election Portal

Official two-round electronic election portal for the **Maharishi Vedic University – NUCK Alumni Association of Cambodia (MVUAC)** Annual Reunion (**Saturday, December 12, 2026** at Sakura Buffet, 2nd Floor, Ratana Plaza).

## Stack
- **Frontend:** React 19 + Vite + Tailwind CSS v4 + Lucide Icons (Khmer primary + English toggle)
- **Backend:** Node.js + Express 5 + Server-Sent Events (SSE) live scoreboard
- **Database:** Turso (`@libsql/client`) with automatic local SQLite fallback (`./data/election.db`) when `TURSO_DATABASE_URL` is blank

## Routes
| Route | Audience | Purpose |
|---|---|---|
| `/` | Guests | Public voting ballot (no login/signin page — unique voting code input directly on ballot) |
| `/results` | Ballroom Projector | Real-time SSE live scoreboard (Round 1 Top-11 cutoff & Round 2 President/VP podium) |
| `/admin` | Committee Only | Hidden passcode-gated admin panel (rounds, candidates, code generation, printable slips, CSV export) |

## Quick Start

1. **Install dependencies:**
   ```bash
   npm run install:all
   ```

2. **Configure `.env`** (see `.env.example`):
   ```env
   PORT=3001
   TURSO_DATABASE_URL=libsql://your-db-name.turso.io
   TURSO_AUTH_TOKEN=your-turso-auth-token
   ADMIN_PASSCODE=mvu2026
   ```
   > Leave `TURSO_DATABASE_URL` empty during local testing to automatically use `./data/election.db`.

3. **Run in development:**
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173`
   - API Server: `http://localhost:3001`

4. **Run in production (single server):**
   ```bash
   npm run build
   npm start
   ```
   Serves both `/api/*` and the compiled React app on `http://localhost:3001`.

## Official 2-Round Election Flow
1. **Round 1 (Public Alumni):** Committee distributes unique Round 1 codes (e.g., `MVU1-XXXXX` via Telegram or printed slips from `/admin`). Attending alumni enter their code on `/`, select 1 candidate, and cast a secret ballot. Top 11 candidates with `> 0` votes qualify for the Executive Committee.
2. **Transition (`/admin`):** Click **Promote Top 11 to Round 2**. The system advances qualified winners, switches to Round 2 (`Waiting`), and generates 1 secret Round 2 code (`MVU2-XXXX`) per elected committee member.
3. **Round 2 (Executive Committee Only):** Committee distributes the Round 2 codes to the 11 newly elected members and sets status to **Open (Live)**. Rank `#1` becomes President (`ប្រធាន`) and Rank `#2` becomes Vice President (`អនុប្រធាន`).

## Demo Seed Codes (Fresh DB Only)
- Admin passcode (default in `.env`): `mvu2026`
- Sample Round 1 codes: `MVU1-DEMO1` through `MVU1-DEMO5` (plus 10 generated guest codes)
- Before the real event, use `/admin` -> **Tally & Reset** to clear rehearsal votes, replace mock candidates, and batch-generate fresh codes.
