import os
import sys
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

from urllib.parse import urlparse, urlunparse
from dotenv import load_dotenv

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert, select, text

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
load_dotenv(Path(__file__).resolve().parents[1] / ".env")

os.environ["NOTIFICATION_LOG_PATH"] = "logs/test-waitlist-notifications.log"

from app.config import normalize_sqlalchemy_url, settings
from app.db import (
    bookings_table,
    create_db_engine,
    interview_slots_table,
    notification_logs_table,
    outbox_events_table,
    users_table,
    waitlist_entries_table,
)
from app.main import create_app
from app.services.waitlist_service import (
    process_outbox_event,
    process_pending_outbox_events,
    record_outbox_failure,
)


def _build_test_db_url() -> str:
    if os.environ.get("TEST_DATABASE_URL"):
        return normalize_sqlalchemy_url(os.environ["TEST_DATABASE_URL"])
    base = normalize_sqlalchemy_url(os.environ.get("DATABASE_URL") or settings.database_url)
    parsed = urlparse(base)
    return urlunparse(parsed._replace(path="/interview_scheduling_test"))


TEST_DB_URL = _build_test_db_url()
HEADERS = {"X-Internal-Api-Key": settings.internal_api_key}


@pytest.fixture(scope="module")
def test_engine():
    engine = create_db_engine(TEST_DB_URL)
    yield engine
    engine.dispose()


@pytest.fixture(autouse=True)
def clean_db(test_engine):
    with test_engine.begin() as conn:
        conn.execute(
            text(
                'TRUNCATE TABLE "NotificationLog", "OutboxEvent", "WaitlistEntry", '
                '"Booking", "InterviewSlot", "PasswordResetToken", "RefreshToken", "User" CASCADE;'
            )
        )


@pytest.fixture()
def client(test_engine):
    app = create_app(db_engine=test_engine, start_worker=False)
    with TestClient(app) as test_client:
        yield test_client


def _seed_user(conn, *, name: str, email: str, role: str = "CANDIDATE") -> uuid.UUID:
    uid = uuid.uuid4()
    conn.execute(
        insert(users_table).values(
            id=uid,
            name=name,
            email=email,
            role=role,
            isActive=True,
        )
    )
    # passwordHash, createdAt, updatedAt are NOT NULL in User table; insert via raw SQL for exact Prisma defaults.
    return uid


def _create_user(conn, *, name: str, email: str, role: str = "CANDIDATE") -> uuid.UUID:
    uid = uuid.uuid4()
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    conn.execute(
        text(
            'INSERT INTO "User" (id, name, email, "passwordHash", role, "isActive", "createdAt", "updatedAt") '
            'VALUES (:id, :name, :email, :hash, CAST(:role AS "UserRole"), true, :now, :now)'
        ),
        {"id": uid, "name": name, "email": email, "hash": "hashed", "role": role, "now": now},
    )
    return uid


def _create_slot(conn, *, admin_id: uuid.UUID, status: str = "AVAILABLE", hours_ahead: int = 4) -> uuid.UUID:
    sid = uuid.uuid4()
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    start = now + timedelta(hours=hours_ahead)
    end = start + timedelta(hours=1)
    conn.execute(
        insert(interview_slots_table).values(
            id=sid,
            interviewerName="Priya",
            interviewerEmail="priya@test.local",
            title="Technical Interview",
            startTime=start,
            endTime=end,
            status=status,
            createdById=admin_id,
            createdAt=now,
            updatedAt=now,
        )
    )
    return sid


def test_internal_api_key_required(client: TestClient):
    res = client.get("/internal/waitlist")
    assert res.status_code == 401

    bad = client.get("/internal/waitlist", headers={"X-Internal-Api-Key": "wrong-key"})
    assert bad.status_code == 401


def test_waitlist_join_rules_and_fifo_order(client: TestClient, test_engine):
    with test_engine.begin() as conn:
        admin_id = _create_user(conn, name="Admin", email="admin@wl.test", role="ADMIN")
        c1 = _create_user(conn, name="Cand 1", email="c1@wl.test")
        c2 = _create_user(conn, name="Cand 2", email="c2@wl.test")
        slot_id = _create_slot(conn, admin_id=admin_id, status="AVAILABLE")

    # Cannot join waitlist when an available slot exists.
    res_available = client.post(
        "/internal/waitlist/join",
        json={"candidateId": str(c1)},
        headers=HEADERS,
    )
    assert res_available.status_code == 409

    # Mark slot BOOKED; now waitlist joins succeed in FIFO order.
    with test_engine.begin() as conn:
        conn.execute(
            text('UPDATE "InterviewSlot" SET status = \'BOOKED\' WHERE id = :sid'),
            {"sid": slot_id},
        )

    join1 = client.post("/internal/waitlist/join", json={"candidateId": str(c1)}, headers=HEADERS)
    assert join1.status_code == 201
    assert join1.json()["entry"]["position"] == 1

    # Duplicate join rejected.
    dup = client.post("/internal/waitlist/join", json={"candidateId": str(c1)}, headers=HEADERS)
    assert dup.status_code == 409

    join2 = client.post("/internal/waitlist/join", json={"candidateId": str(c2)}, headers=HEADERS)
    assert join2.status_code == 201
    assert join2.json()["entry"]["position"] == 2

    leave1 = client.post("/internal/waitlist/leave", json={"candidateId": str(c1)}, headers=HEADERS)
    assert leave1.status_code == 200

    status2 = client.get(f"/internal/waitlist/status/{c2}", headers=HEADERS)
    assert status2.status_code == 200
    assert status2.json()["entry"]["position"] == 1


def test_outbox_recovery_and_idempotency_prevent_double_assignment(client: TestClient, test_engine):
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    event_id = uuid.uuid4()

    with test_engine.begin() as conn:
        admin_id = _create_user(conn, name="Admin", email="admin@rec.test", role="ADMIN")
        holder_id = _create_user(conn, name="Holder", email="holder@rec.test")
        waiter1_id = _create_user(conn, name="Waiter 1", email="waiter1@rec.test")
        waiter2_id = _create_user(conn, name="Waiter 2", email="waiter2@rec.test")

        slot_id = _create_slot(conn, admin_id=admin_id, status="BOOKED")
        booking_id = uuid.uuid4()
        conn.execute(
            insert(bookings_table).values(
                id=booking_id,
                slotId=slot_id,
                candidateId=holder_id,
                status="ACTIVE",
                source="DIRECT",
                createdAt=now,
                updatedAt=now,
            )
        )

    # Waiters join while slot is booked.
    w1 = client.post("/internal/waitlist/join", json={"candidateId": str(waiter1_id)}, headers=HEADERS)
    w2 = client.post("/internal/waitlist/join", json={"candidateId": str(waiter2_id)}, headers=HEADERS)
    assert w1.status_code == 201
    assert w2.status_code == 201

    # Simulate cancellation occurring while Python service was DOWN:
    # TypeScript atomically cancelled holder's booking, freed slot, and queued PENDING OutboxEvent.
    with test_engine.begin() as conn:
        conn.execute(
            text('UPDATE "Booking" SET status = \'CANCELLED\', "cancelledAt" = :now WHERE id = :bid'),
            {"now": now, "bid": booking_id},
        )
        conn.execute(
            text('UPDATE "InterviewSlot" SET status = \'AVAILABLE\' WHERE id = :sid'),
            {"sid": slot_id},
        )
        conn.execute(
            insert(outbox_events_table).values(
                id=event_id,
                eventType="SLOT_FREED",
                aggregateType="InterviewSlot",
                aggregateId=slot_id,
                idempotencyKey=f"slot_freed:{booking_id}:{slot_id}",
                payload={"slotId": str(slot_id), "previousBookingId": str(booking_id)},
                status="PENDING",
                attempts=0,
                nextRetryAt=now - timedelta(seconds=1),
                createdAt=now,
                updatedAt=now,
            )
        )

    # Service comes back up -> worker processes pending events.
    summary = process_pending_outbox_events(test_engine)
    assert summary["processedCount"] == 1
    assert summary["results"][0]["assigned"] is True
    assert summary["results"][0]["candidateId"] == str(waiter1_id)

    # Run the SAME cancellation event TWICE sequentially AND concurrently -> must NOT assign twice!
    second_run = client.post(
        "/internal/events/process",
        json={"eventId": str(event_id)},
        headers=HEADERS,
    )
    assert second_run.status_code == 200
    assert second_run.json()["alreadyProcessed"] is True
    assert second_run.json()["assigned"] is False

    with ThreadPoolExecutor(max_workers=2) as pool:
        concurrent_runs = list(
            pool.map(lambda _: process_outbox_event(test_engine, event_id), [1, 2])
        )
    assert all(r["alreadyProcessed"] is True and r["assigned"] is False for r in concurrent_runs)

    # Verify DB invariants: exactly 1 ACTIVE booking (for waiter1), waiter2 still WAITING, notification logged.
    with test_engine.connect() as conn:
        active_bookings = conn.execute(
            select(bookings_table).where(bookings_table.c.status == "ACTIVE")
        ).mappings().all()
        assert len(active_bookings) == 1
        assert active_bookings[0]["candidateId"] == waiter1_id
        assert active_bookings[0]["source"] == "WAITLIST"

        w2_entry = conn.execute(
            select(waitlist_entries_table).where(waitlist_entries_table.c.candidateId == waiter2_id)
        ).mappings().first()
        assert w2_entry is not None
        assert w2_entry["status"] == "WAITING"

        notifs = conn.execute(
            select(notification_logs_table).where(
                notification_logs_table.c.recipientEmail == "waiter1@rec.test"
            )
        ).mappings().all()
        assert len(notifs) == 1


def test_exponential_backoff_on_outbox_failure(test_engine):
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    event_id = uuid.uuid4()

    with test_engine.begin() as conn:
        admin_id = _create_user(conn, name="Admin", email="admin@retry.test", role="ADMIN")
        slot_id = _create_slot(conn, admin_id=admin_id, status="AVAILABLE")
        conn.execute(
            insert(outbox_events_table).values(
                id=event_id,
                eventType="SLOT_FREED",
                aggregateType="InterviewSlot",
                aggregateId=slot_id,
                idempotencyKey=f"retry-test:{event_id}",
                payload={"slotId": str(slot_id)},
                status="PENDING",
                attempts=0,
                nextRetryAt=now,
                createdAt=now,
                updatedAt=now,
            )
        )

    f1 = record_outbox_failure(test_engine, event_id, "Simulated transient error 1")
    assert f1["attempts"] == 1
    assert f1["backoffSeconds"] == 2

    f2 = record_outbox_failure(test_engine, event_id, "Simulated transient error 2")
    assert f2["attempts"] == 2
    assert f2["backoffSeconds"] == 4
