# Engineering Notes — Interview Scheduling System

> **Note for submission:** Review and rewrite any section below in your own words before final submission so it reflects your exact understanding during the live interview.

## 1. Three Core Engineering Problems & Solutions

1. **Simultaneous booking for the last available slot:**  
   Booking runs inside a single PostgreSQL transaction using row-level locking (`SELECT ... FROM "InterviewSlot" WHERE id = $1 FOR UPDATE`). The second concurrent request blocks until the first commits, then sees `status = 'BOOKED'` and receives `409 Conflict`. As a database-level safety net, two partial unique indexes (`Booking_active_slot_unique` and `Booking_active_candidate_unique`) make double booking impossible even if application checks are bypassed.
2. **Candidate A altering a booking ID to access Candidate B's booking (IDOR):**  
   Every booking endpoint extracts the authenticated `user.sub` and `user.role` from the verified JWT (never from request parameters/body) and checks `booking.candidateId === req.user.sub` (or `role === 'ADMIN'`) before returning, rescheduling, or cancelling the record. Mismatches immediately return `403 Forbidden`.
3. **Slot cancelled while the Python waitlist service is down:**  
   We use the **Transactional Outbox** pattern. When a booking is cancelled or rescheduled, the TypeScript API updates the booking, frees the slot, and inserts a `PENDING` `OutboxEvent` (`SLOT_FREED`) inside the **same PostgreSQL transaction**. If the best-effort HTTP ping to Python fails, the cancellation still succeeds and the event remains durably stored. When Python comes back online, its background worker polls `OutboxEvent` (`status IN ('PENDING', 'FAILED') AND nextRetryAt <= NOW()`), locks the event `FOR UPDATE`, and assigns the freed slot to the earliest `WAITING` candidate in FIFO order. Running the same cancellation twice is safe because `OutboxEvent.status === 'PROCESSED'` short-circuits and `WaitlistEntry_assigned_event_unique` prevents duplicate assignments.

## 2. Authentication Design & Trade-Offs

- **Method:** Short-lived stateless **JWT access tokens (15m, HS256)** paired with stateful **opaque refresh tokens (7d)** stored as **SHA-256 hashes** in PostgreSQL, plus **bcrypt** password hashing and sliding-window login rate limiting (`429`).
- **Why chosen:** Stateless access tokens keep API authorization fast without a DB lookup on every read, while stateful hashed refresh tokens enable instant **logout revocation**, **refresh token rotation**, **reuse detection** (revoking the whole token family if a rotated token is replayed), and invalidating all sessions on **single-use 1-hour password reset**. Public signup hardcodes `CANDIDATE` role regardless of request payload.

## 3. TypeScript ↔ Python Communication & Rejected Option

- **Chosen design:** Internal authenticated HTTP (`X-Internal-Api-Key`) for real-time waitlist actions and immediate outbox nudges, backed by **PostgreSQL `OutboxEvent`** polling with exponential backoff (`min(300, 2^attempts)` seconds) via **SQLAlchemy Core** (Prisma remains sole owner of schema migrations).
- **Rejected option:** **Redis / RabbitMQ message broker** or **synchronous HTTP-only calls without an outbox**. Pure synchronous HTTP loses cancellation notifications whenever Python is restarting/down. Adding RabbitMQ/Redis introduces extra infrastructure and the dual-write problem (DB commit succeeds while message publish fails) without improving reliability for a single-database assessment workload.

## 4. Weaknesses & What Breaks First at 10,000 Candidates

- **Current weaknesses:** (a) Login rate limiting uses an in-memory `Map`, which resets on restart and does not share state across multiple Node instances; (b) `NotificationLog` only writes to a database table and log file rather than a real SMTP queue; (c) no cursor pagination on slot/admin lists.
- **First bottleneck at 10,000 candidates:** If thousands of candidates refresh available slots simultaneously and poll every few seconds, **PostgreSQL connection pool saturation (`pg.Pool`)** and repeated uncached `GET /api/slots` queries will bottleneck first, followed by **lock contention** if all candidates click the same single slot. Next scaling steps: Redis-backed rate limiting + short-TTL read cache (invalidated on book/cancel), PgBouncer connection pooling, and cursor pagination.

## 5. AI Tools Used & Corrections Made

- **Tools used:** Used an AI coding assistant for scaffolding TypeScript/FastAPI boilerplate, OpenAPI documentation, and test case structure.
- **Suggestions corrected/verified:**
  1. **Express 5 `req.query` mutation:** Initial validation middleware tried `Object.assign(req.query, parsed)`, which fails to persist in Express 5 because `req.query` is a getter re-parsed on every access; changed to store validated query/params on `res.locals`.
  2. **PostgreSQL `TIMESTAMP(3)` vs Python microsecond precision:** Waitlist FIFO position comparison initially compared microsecond-precision Python timestamps against Prisma's `TIMESTAMP(3)` millisecond columns, causing an off-by-one position count; fixed by truncating Python timestamps to milliseconds and ordering strictly by `(createdAt, id)`.
  3. **Local Windows PostgreSQL port conflict:** Avoided port `5433` collision with local Windows PostgreSQL services by moving Docker PostgreSQL to `5434` and verifying connections inside the container.
