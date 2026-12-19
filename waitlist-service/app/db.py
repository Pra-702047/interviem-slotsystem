from sqlalchemy import Boolean, Column, DateTime, Integer, MetaData, String, Table, Text, create_engine
from sqlalchemy.dialects.postgresql import ENUM, JSONB, UUID
from sqlalchemy.engine import Engine

from app.config import normalize_sqlalchemy_url, settings

metadata = MetaData()

user_role_enum = ENUM("ADMIN", "CANDIDATE", name="UserRole", create_type=False)
slot_status_enum = ENUM("AVAILABLE", "BOOKED", "CANCELLED", name="SlotStatus", create_type=False)
booking_status_enum = ENUM("ACTIVE", "CANCELLED", "RESCHEDULED", name="BookingStatus", create_type=False)
booking_source_enum = ENUM("DIRECT", "WAITLIST", name="BookingSource", create_type=False)
waitlist_status_enum = ENUM("WAITING", "ASSIGNED", "CANCELLED", name="WaitlistStatus", create_type=False)
outbox_status_enum = ENUM("PENDING", "PROCESSING", "PROCESSED", "FAILED", name="OutboxStatus", create_type=False)
notification_channel_enum = ENUM(
    "PASSWORD_RESET",
    "WAITLIST_ASSIGNMENT",
    "BOOKING_CONFIRMATION",
    "BOOKING_CANCELLATION",
    name="NotificationChannel",
    create_type=False,
)

users_table = Table(
    "User",
    metadata,
    Column("id", UUID(as_uuid=True), primary_key=True),
    Column("name", String, nullable=False),
    Column("email", String, nullable=False),
    Column("role", user_role_enum, nullable=False),
    Column("isActive", Boolean, nullable=False),
)

interview_slots_table = Table(
    "InterviewSlot",
    metadata,
    Column("id", UUID(as_uuid=True), primary_key=True),
    Column("interviewerName", String, nullable=False),
    Column("interviewerEmail", String, nullable=False),
    Column("title", String, nullable=False),
    Column("startTime", DateTime, nullable=False),
    Column("endTime", DateTime, nullable=False),
    Column("status", slot_status_enum, nullable=False),
    Column("createdById", UUID(as_uuid=True), nullable=False),
    Column("createdAt", DateTime, nullable=False),
    Column("updatedAt", DateTime, nullable=False),
)

bookings_table = Table(
    "Booking",
    metadata,
    Column("id", UUID(as_uuid=True), primary_key=True),
    Column("slotId", UUID(as_uuid=True), nullable=False),
    Column("candidateId", UUID(as_uuid=True), nullable=False),
    Column("status", booking_status_enum, nullable=False),
    Column("source", booking_source_enum, nullable=False),
    Column("notes", Text, nullable=True),
    Column("rescheduledFromBookingId", UUID(as_uuid=True), nullable=True),
    Column("cancelledAt", DateTime, nullable=True),
    Column("createdAt", DateTime, nullable=False),
    Column("updatedAt", DateTime, nullable=False),
)

waitlist_entries_table = Table(
    "WaitlistEntry",
    metadata,
    Column("id", UUID(as_uuid=True), primary_key=True),
    Column("candidateId", UUID(as_uuid=True), nullable=False),
    Column("status", waitlist_status_enum, nullable=False),
    Column("assignedSlotId", UUID(as_uuid=True), nullable=True),
    Column("assignedBookingId", UUID(as_uuid=True), nullable=True),
    Column("assignedByEventId", UUID(as_uuid=True), nullable=True),
    Column("assignedAt", DateTime, nullable=True),
    Column("createdAt", DateTime, nullable=False),
    Column("updatedAt", DateTime, nullable=False),
)

outbox_events_table = Table(
    "OutboxEvent",
    metadata,
    Column("id", UUID(as_uuid=True), primary_key=True),
    Column("eventType", String, nullable=False),
    Column("aggregateType", String, nullable=False),
    Column("aggregateId", UUID(as_uuid=True), nullable=False),
    Column("idempotencyKey", String, nullable=False),
    Column("payload", JSONB, nullable=False),
    Column("status", outbox_status_enum, nullable=False),
    Column("attempts", Integer, nullable=False),
    Column("nextRetryAt", DateTime, nullable=False),
    Column("lastError", Text, nullable=True),
    Column("processedAt", DateTime, nullable=True),
    Column("createdAt", DateTime, nullable=False),
    Column("updatedAt", DateTime, nullable=False),
)

notification_logs_table = Table(
    "NotificationLog",
    metadata,
    Column("id", UUID(as_uuid=True), primary_key=True),
    Column("channel", notification_channel_enum, nullable=False),
    Column("recipientEmail", String, nullable=False),
    Column("subject", String, nullable=False),
    Column("message", Text, nullable=False),
    Column("metadata", JSONB, nullable=True),
    Column("createdAt", DateTime, nullable=False),
)


def create_db_engine(database_url: str | None = None) -> Engine:
    url = normalize_sqlalchemy_url(database_url or settings.database_url)
    return create_engine(url, pool_pre_ping=True, future=True)


engine = create_db_engine()
