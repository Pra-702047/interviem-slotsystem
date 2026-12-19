# Database Entity-Relationship Diagram & Constraints

```mermaid
erDiagram
    User ||--o{ RefreshToken : has
    User ||--o{ PasswordResetToken : requests
    User ||--o{ InterviewSlot : creates
    User ||--o{ Booking : makes
    User ||--o{ WaitlistEntry : joins
    InterviewSlot ||--o{ Booking : receives
    InterviewSlot ||--o{ WaitlistEntry : assigned_to
    Booking ||--o| WaitlistEntry : fulfilled_by

    User {
        uuid id PK
        string name
        string email UK
        string passwordHash
        UserRole role "ADMIN | CANDIDATE"
        boolean isActive
        datetime createdAt
        datetime updatedAt
    }

    RefreshToken {
        uuid id PK
        uuid userId FK
        string tokenHash UK "SHA-256 hash"
        uuid familyId "Reuse detection"
        datetime expiresAt
        datetime revokedAt
        string replacedByTokenHash
        datetime createdAt
    }

    PasswordResetToken {
        uuid id PK
        uuid userId FK
        string tokenHash UK "SHA-256 hash"
        datetime expiresAt "1 hour TTL"
        datetime usedAt "Single-use guard"
        datetime createdAt
    }

    InterviewSlot {
        uuid id PK
        string interviewerName
        string interviewerEmail
        string title
        datetime startTime
        datetime endTime
        SlotStatus status "AVAILABLE | BOOKED | CANCELLED"
        uuid createdById FK
        datetime createdAt
        datetime updatedAt
    }

    Booking {
        uuid id PK
        uuid slotId FK
        uuid candidateId FK
        BookingStatus status "ACTIVE | CANCELLED | RESCHEDULED"
        BookingSource source "DIRECT | WAITLIST"
        string notes
        uuid rescheduledFromBookingId
        datetime cancelledAt
        datetime createdAt
        datetime updatedAt
    }

    WaitlistEntry {
        uuid id PK
        uuid candidateId FK
        WaitlistStatus status "WAITING | ASSIGNED | CANCELLED"
        uuid assignedSlotId FK
        uuid assignedBookingId FK "Unique"
        uuid assignedByEventId "Unique when set"
        datetime assignedAt
        datetime createdAt
        datetime updatedAt
    }

    OutboxEvent {
        uuid id PK
        string eventType "SLOT_FREED"
        string aggregateType
        uuid aggregateId
        string idempotencyKey UK
        jsonb payload
        OutboxStatus status "PENDING | PROCESSING | PROCESSED | FAILED"
        int attempts
        datetime nextRetryAt
        string lastError
        datetime processedAt
        datetime createdAt
        datetime updatedAt
    }

    NotificationLog {
        uuid id PK
        NotificationChannel channel
        string recipientEmail
        string subject
        string message
        jsonb metadata
        datetime createdAt
    }
```

## PostgreSQL Integrity & Concurrency Constraints

Beyond standard Prisma schema keys, the SQL migration enforces database-level invariants:

1. **No overlapping active slots per interviewer (`btree_gist` exclusion constraint):**
   ```sql
   EXCLUDE USING gist (
     "interviewerEmail" WITH =,
     tsrange("startTime", "endTime", '[)') WITH &&
   ) WHERE ("status" <> 'CANCELLED')
   ```
   Allows adjacent slots like `10:00–11:00` and `11:00–12:00` while blocking any overlapping interval even under concurrent admin requests.
2. **Valid time range check:** `CHECK ("endTime" > "startTime")`.
3. **One active booking per slot:** Partial unique index on `"Booking"("slotId") WHERE ("status" = 'ACTIVE')`.
4. **One active booking per candidate:** Partial unique index on `"Booking"("candidateId") WHERE ("status" = 'ACTIVE')`.
5. **One waiting waitlist entry per candidate:** Partial unique index on `"WaitlistEntry"("candidateId") WHERE ("status" = 'WAITING')`.
6. **Idempotent waitlist assignment per cancellation event:** Partial unique index on `"WaitlistEntry"("assignedByEventId") WHERE ("assignedByEventId" IS NOT NULL)`.
