# Interview Scheduling System

A concurrency-safe **Interview Scheduling System** built with **TypeScript / Express / Prisma 7 / PostgreSQL**, a **Python / FastAPI / SQLAlchemy Core** waitlist worker service, and a **React / TypeScript / Tailwind CSS / Vite** frontend.

## Architecture Overview

- **`backend/` (Port `5000`)**: Main REST API (Express 5 + TypeScript + Prisma 7 + `@prisma/adapter-pg`).
  - JWT access tokens (15m) + rotating SHA-256 hashed refresh tokens (7d) with reuse detection
  - Single-use 1-hour password reset tokens written to logs (`logs/notifications.log` + `NotificationLog` table)
  - Role-based access control (`ADMIN`, `CANDIDATE`) — public signup strictly creates `CANDIDATE`
  - Login rate limiting (`429 Too Many Requests`)
  - Concurrency-safe booking via PostgreSQL `SELECT ... FOR UPDATE` + partial unique indexes + `btree_gist` non-overlapping interviewer slot exclusion constraint
  - Transactional Outbox (`OutboxEvent`) for durable slot release notifications
  - Live Swagger UI at `http://localhost:5000/api-docs`
- **`waitlist-service/` (Port `8000`)**: Python FastAPI + SQLAlchemy Core service (reads/writes Prisma tables without modifying schema).
  - FIFO waitlist (`join`, `leave`, `status`) when all future slots are full
  - Background polling worker + internal authenticated HTTP endpoint (`X-Internal-Api-Key`)
  - Idempotent event processing (running twice for the same cancellation never assigns twice)
  - Exponential backoff retry (`FAILED` -> `2^attempts` seconds) when transient errors occur
- **`frontend/` (Port `5173`)**: React + TypeScript + Tailwind + Axios + Vite screen for login/signup/reset, Candidate dashboard, and Admin dashboard.

See [Database ER Diagram & Constraints](docs/DATABASE_ERD.md) and [Engineering Notes](docs/ENGINEERING_NOTES.md).

---

## Prerequisites

- Docker Desktop (PostgreSQL 16 container)
- Node.js 22+
- Python 3.11+

---

## Local Setup & Run Instructions (Windows PowerShell)

### 1. Start PostgreSQL (Docker)

From the project root:

```powershell
docker compose up -d
```

PostgreSQL runs on host port `5434` (`interview_scheduling` and `interview_scheduling_test`).
> Never run `docker compose down -v` if you want to keep your database volume.

### 2. Setup & Run Backend (`backend/`)

```powershell
cd backend
npm install
npx prisma migrate deploy --config prisma7.config.ts
npx prisma generate --config prisma7.config.ts
npm run seed
npm run dev
```

- Backend API: `http://localhost:5000`
- Swagger API Docs: `http://localhost:5000/api-docs`

### 3. Setup & Run Python Waitlist Service (`waitlist-service/`)

Open a second terminal:

```powershell
cd waitlist-service
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8000 --reload
```

- FastAPI Docs: `http://localhost:8000/docs`

### 4. Setup & Run Frontend (`frontend/`)

Open a third terminal:

```powershell
cd frontend
npm install
npm run dev
```

- Frontend UI: `http://localhost:5173`

---

## Seeded Demo Logins

After running `npm run seed` in `backend/`:

| Role | Email | Password |
| :--- | :--- | :--- |
| **Admin** | `admin@interview.demo` | `AdminPass123!` |
| **Candidate 1** | `candidate1@interview.demo` | `CandidatePass123!` |
| **Candidate 2** | `candidate2@interview.demo` | `CandidatePass123!` |

---

## Running Automated Tests (Real PostgreSQL)

Ensure migrations are applied to the isolated test database (`interview_scheduling_test`):

```powershell
cd backend
$env:DATABASE_URL="postgresql://<POSTGRES_USER>:<POSTGRES_PASSWORD>@localhost:5434/interview_scheduling_test?schema=public"
npx prisma migrate deploy --config prisma7.config.ts
npm test
```

Run Python waitlist & outbox recovery tests:

```powershell
cd waitlist-service
.\.venv\Scripts\python.exe -m pytest -v
```

### What the tests prove
1. **Concurrent booking race condition**: Two simultaneous requests for the last slot -> strictly 1 succeeds (`201`), 1 gets `409 Conflict`.
2. **IDOR / Ownership protection**: Candidate A changing a booking ID to access/reschedule/cancel Candidate B's booking gets `403 Forbidden`.
3. **Outbox durability & idempotency**: Cancelling a booking while Python is down persists a `PENDING` `OutboxEvent` in PostgreSQL; when Python recovers, the worker assigns the slot in FIFO order, and running the same cancellation twice never assigns twice.
4. **Auth & constraints**: Public signup forces `CANDIDATE`, login rate-limiting returns `429`, refresh token reuse revokes the session family, single-use reset tokens log without emailing, and overlapping interviewer slots fail with `409`.
