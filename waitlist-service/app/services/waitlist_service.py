import uuid
from datetime import timedelta
from typing import Any

from fastapi import HTTPException
from sqlalchemy import and_, func, insert, select, update
from sqlalchemy.engine import Engine

from app.db import (
    bookings_table,
    interview_slots_table,
    outbox_events_table,
    users_table,
    waitlist_entries_table,
)
from app.logger import utc_now_naive, write_waitlist_notification


def _serialize_dt(dt: Any) -> str | None:
    if dt is None:
        return None
    return dt.isoformat() + "Z" if dt.tzinfo is None else dt.isoformat()


def join_waitlist(engine: Engine, candidate_id: uuid.UUID) -> dict[str, Any]:
    now = utc_now_naive()

    with engine.begin() as conn:
        user = conn.execute(
            select(users_table).where(users_table.c.id == candidate_id)
        ).mappings().first()

        if not user or not user["isActive"]:
            raise HTTPException(status_code=404, detail="Candidate account not found")
        if user["role"] != "CANDIDATE":
            raise HTTPException(status_code=403, detail="Only candidates can join the waitlist")

        active_booking = conn.execute(
            select(bookings_table.c.id).where(
                and_(
                    bookings_table.c.candidateId == candidate_id,
                    bookings_table.c.status == "ACTIVE",
                )
            )
        ).first()
        if active_booking:
            raise HTTPException(
                status_code=409,
                detail="You already have an active interview booking",
            )

        existing_waiting = conn.execute(
            select(waitlist_entries_table).where(
                and_(
                    waitlist_entries_table.c.candidateId == candidate_id,
                    waitlist_entries_table.c.status == "WAITING",
                )
            )
        ).mappings().first()
        if existing_waiting:
            raise HTTPException(status_code=409, detail="You are already on the waitlist")

        available_slot = conn.execute(
            select(interview_slots_table.c.id).where(
                and_(
                    interview_slots_table.c.status == "AVAILABLE",
                    interview_slots_table.c.startTime > now,
                )
            )
        ).first()
        if available_slot:
            raise HTTPException(
                status_code=409,
                detail="Available slots exist. Please book an available slot instead of joining the waitlist.",
            )

        entry_id = uuid.uuid4()
        inserted = conn.execute(
            insert(waitlist_entries_table)
            .values(
                id=entry_id,
                candidateId=candidate_id,
                status="WAITING",
                createdAt=now,
                updatedAt=now,
            )
            .returning(waitlist_entries_table.c.createdAt)
        ).one()
        entry_created_at = inserted[0]

        position = conn.execute(
            select(func.count()).select_from(waitlist_entries_table).where(
                and_(
                    waitlist_entries_table.c.status == "WAITING",
                    (waitlist_entries_table.c.createdAt < entry_created_at)
                    | and_(
                        waitlist_entries_table.c.createdAt == entry_created_at,
                        waitlist_entries_table.c.id <= entry_id,
                    ),
                )
            )
        ).scalar_one()

        return {
            "entry": {
                "id": str(entry_id),
                "candidateId": str(candidate_id),
                "status": "WAITING",
                "position": int(position),
                "createdAt": _serialize_dt(entry_created_at),
            }
        }


def leave_waitlist(engine: Engine, candidate_id: uuid.UUID) -> dict[str, Any]:
    now = utc_now_naive()

    with engine.begin() as conn:
        result = conn.execute(
            update(waitlist_entries_table)
            .where(
                and_(
                    waitlist_entries_table.c.candidateId == candidate_id,
                    waitlist_entries_table.c.status == "WAITING",
                )
            )
            .values(status="CANCELLED", updatedAt=now)
            .returning(waitlist_entries_table.c.id)
        ).first()

        if not result:
            raise HTTPException(status_code=404, detail="No active waitlist entry found")

        return {
            "message": "Removed from waitlist",
            "entryId": str(result[0]),
        }


def get_candidate_waitlist_status(engine: Engine, candidate_id: uuid.UUID) -> dict[str, Any]:
    with engine.connect() as conn:
        entry = conn.execute(
            select(waitlist_entries_table)
            .where(waitlist_entries_table.c.candidateId == candidate_id)
            .order_by(waitlist_entries_table.c.createdAt.desc())
            .limit(1)
        ).mappings().first()

        total_waiting = conn.execute(
            select(func.count())
            .select_from(waitlist_entries_table)
            .where(waitlist_entries_table.c.status == "WAITING")
        ).scalar_one()

        if not entry:
            return {"entry": None, "totalWaiting": int(total_waiting)}

        position: int | None = None
        if entry["status"] == "WAITING":
            position = int(
                conn.execute(
                    select(func.count())
                    .select_from(waitlist_entries_table)
                    .where(
                        and_(
                            waitlist_entries_table.c.status == "WAITING",
                            (waitlist_entries_table.c.createdAt < entry["createdAt"])
                            | and_(
                                waitlist_entries_table.c.createdAt == entry["createdAt"],
                                waitlist_entries_table.c.id <= entry["id"],
                            ),
                        )
                    )
                ).scalar_one()
            )

        return {
            "entry": {
                "id": str(entry["id"]),
                "candidateId": str(entry["candidateId"]),
                "status": entry["status"],
                "position": position,
                "assignedSlotId": str(entry["assignedSlotId"]) if entry["assignedSlotId"] else None,
                "assignedBookingId": str(entry["assignedBookingId"]) if entry["assignedBookingId"] else None,
                "assignedAt": _serialize_dt(entry["assignedAt"]),
                "createdAt": _serialize_dt(entry["createdAt"]),
            },
            "totalWaiting": int(total_waiting),
        }


def list_waitlist_entries(engine: Engine) -> dict[str, Any]:
    with engine.connect() as conn:
        rows = conn.execute(
            select(
                waitlist_entries_table.c.id,
                waitlist_entries_table.c.candidateId,
                waitlist_entries_table.c.status,
                waitlist_entries_table.c.assignedSlotId,
                waitlist_entries_table.c.assignedBookingId,
                waitlist_entries_table.c.assignedByEventId,
                waitlist_entries_table.c.assignedAt,
                waitlist_entries_table.c.createdAt,
                users_table.c.name.label("candidateName"),
                users_table.c.email.label("candidateEmail"),
            )
            .select_from(
                waitlist_entries_table.join(
                    users_table, waitlist_entries_table.c.candidateId == users_table.c.id
                )
            )
            .order_by(waitlist_entries_table.c.createdAt.asc())
        ).mappings().all()

        return {
            "entries": [
                {
                    "id": str(r["id"]),
                    "candidateId": str(r["candidateId"]),
                    "candidateName": r["candidateName"],
                    "candidateEmail": r["candidateEmail"],
                    "status": r["status"],
                    "assignedSlotId": str(r["assignedSlotId"]) if r["assignedSlotId"] else None,
                    "assignedBookingId": str(r["assignedBookingId"]) if r["assignedBookingId"] else None,
                    "assignedByEventId": str(r["assignedByEventId"]) if r["assignedByEventId"] else None,
                    "assignedAt": _serialize_dt(r["assignedAt"]),
                    "createdAt": _serialize_dt(r["createdAt"]),
                }
                for r in rows
            ]
        }


def process_outbox_event(engine: Engine, event_id: uuid.UUID) -> dict[str, Any]:
    """Idempotently process a single OutboxEvent using row-level locking."""
    now = utc_now_naive()

    with engine.begin() as conn:
        event = conn.execute(
            select(outbox_events_table)
            .where(outbox_events_table.c.id == event_id)
            .with_for_update()
        ).mappings().first()

        if not event:
            raise HTTPException(status_code=404, detail=f"OutboxEvent {event_id} not found")

        if event["status"] == "PROCESSED":
            return {
                "eventId": str(event_id),
                "status": "PROCESSED",
                "alreadyProcessed": True,
                "assigned": False,
            }

        # Guard against duplicate assignment if an earlier run already assigned this event id.
        prior_assignment = conn.execute(
            select(waitlist_entries_table.c.id, waitlist_entries_table.c.assignedBookingId).where(
                waitlist_entries_table.c.assignedByEventId == event_id
            )
        ).mappings().first()
        if prior_assignment:
            conn.execute(
                update(outbox_events_table)
                .where(outbox_events_table.c.id == event_id)
                .values(status="PROCESSED", processedAt=now, updatedAt=now)
            )
            return {
                "eventId": str(event_id),
                "status": "PROCESSED",
                "alreadyProcessed": True,
                "assigned": False,
                "bookingId": str(prior_assignment["assignedBookingId"]),
            }

        payload = event["payload"] or {}
        slot_id_raw = payload.get("slotId")
        if not slot_id_raw:
            conn.execute(
                update(outbox_events_table)
                .where(outbox_events_table.c.id == event_id)
                .values(
                    status="PROCESSED",
                    attempts=event["attempts"] + 1,
                    processedAt=now,
                    lastError="Missing slotId in payload",
                    updatedAt=now,
                )
            )
            return {
                "eventId": str(event_id),
                "status": "PROCESSED",
                "alreadyProcessed": False,
                "assigned": False,
            }

        slot_id = uuid.UUID(str(slot_id_raw))
        slot = conn.execute(
            select(interview_slots_table)
            .where(interview_slots_table.c.id == slot_id)
            .with_for_update()
        ).mappings().first()

        if not slot or slot["status"] != "AVAILABLE" or slot["startTime"] <= now:
            conn.execute(
                update(outbox_events_table)
                .where(outbox_events_table.c.id == event_id)
                .values(
                    status="PROCESSED",
                    attempts=event["attempts"] + 1,
                    processedAt=now,
                    lastError="Slot is no longer available for waitlist assignment",
                    updatedAt=now,
                )
            )
            return {
                "eventId": str(event_id),
                "status": "PROCESSED",
                "alreadyProcessed": False,
                "assigned": False,
            }

        # Pick the earliest WAITING candidate (FIFO) who does not already hold an active booking.
        while True:
            waiting_entry = conn.execute(
                select(waitlist_entries_table)
                .where(waitlist_entries_table.c.status == "WAITING")
                .order_by(waitlist_entries_table.c.createdAt.asc(), waitlist_entries_table.c.id.asc())
                .limit(1)
                .with_for_update(skip_locked=True)
            ).mappings().first()

            if not waiting_entry:
                conn.execute(
                    update(outbox_events_table)
                    .where(outbox_events_table.c.id == event_id)
                    .values(
                        status="PROCESSED",
                        attempts=event["attempts"] + 1,
                        processedAt=now,
                        lastError=None,
                        updatedAt=now,
                    )
                )
                return {
                    "eventId": str(event_id),
                    "status": "PROCESSED",
                    "alreadyProcessed": False,
                    "assigned": False,
                }

            candidate_id = waiting_entry["candidateId"]
            candidate = conn.execute(
                select(users_table).where(users_table.c.id == candidate_id)
            ).mappings().first()

            has_active_booking = conn.execute(
                select(bookings_table.c.id).where(
                    and_(
                        bookings_table.c.candidateId == candidate_id,
                        bookings_table.c.status == "ACTIVE",
                    )
                )
            ).first()

            if not candidate or not candidate["isActive"] or has_active_booking:
                conn.execute(
                    update(waitlist_entries_table)
                    .where(waitlist_entries_table.c.id == waiting_entry["id"])
                    .values(status="CANCELLED", updatedAt=now)
                )
                continue

            booking_id = uuid.uuid4()
            conn.execute(
                insert(bookings_table).values(
                    id=booking_id,
                    slotId=slot_id,
                    candidateId=candidate_id,
                    status="ACTIVE",
                    source="WAITLIST",
                    notes="Automatically assigned from FIFO waitlist",
                    createdAt=now,
                    updatedAt=now,
                )
            )

            conn.execute(
                update(interview_slots_table)
                .where(interview_slots_table.c.id == slot_id)
                .values(status="BOOKED", updatedAt=now)
            )

            conn.execute(
                update(waitlist_entries_table)
                .where(waitlist_entries_table.c.id == waiting_entry["id"])
                .values(
                    status="ASSIGNED",
                    assignedSlotId=slot_id,
                    assignedBookingId=booking_id,
                    assignedByEventId=event_id,
                    assignedAt=now,
                    updatedAt=now,
                )
            )

            conn.execute(
                update(outbox_events_table)
                .where(outbox_events_table.c.id == event_id)
                .values(
                    status="PROCESSED",
                    attempts=event["attempts"] + 1,
                    processedAt=now,
                    lastError=None,
                    updatedAt=now,
                )
            )

            write_waitlist_notification(
                conn,
                recipient_email=candidate["email"],
                subject="Waitlist Slot Assigned",
                message=(
                    f"Good news {candidate['name']}! A cancelled interview slot "
                    f"({slot['title']} with {slot['interviewerName']} at {_serialize_dt(slot['startTime'])}) "
                    f"has been automatically assigned to you from the waitlist."
                ),
                metadata={
                    "candidateId": str(candidate_id),
                    "slotId": str(slot_id),
                    "bookingId": str(booking_id),
                    "waitlistEntryId": str(waiting_entry["id"]),
                    "outboxEventId": str(event_id),
                },
            )

            return {
                "eventId": str(event_id),
                "status": "PROCESSED",
                "alreadyProcessed": False,
                "assigned": True,
                "candidateId": str(candidate_id),
                "slotId": str(slot_id),
                "bookingId": str(booking_id),
                "waitlistEntryId": str(waiting_entry["id"]),
            }


def record_outbox_failure(engine: Engine, event_id: uuid.UUID, error_message: str) -> dict[str, Any]:
    now = utc_now_naive()
    with engine.begin() as conn:
        event = conn.execute(
            select(outbox_events_table)
            .where(outbox_events_table.c.id == event_id)
            .with_for_update()
        ).mappings().first()
        if not event or event["status"] == "PROCESSED":
            return {"updated": False}

        next_attempts = int(event["attempts"]) + 1
        backoff_seconds = min(300, 2**next_attempts)
        next_retry_at = now + timedelta(seconds=backoff_seconds)

        conn.execute(
            update(outbox_events_table)
            .where(outbox_events_table.c.id == event_id)
            .values(
                status="FAILED",
                attempts=next_attempts,
                nextRetryAt=next_retry_at,
                lastError=error_message[:1000],
                updatedAt=now,
            )
        )
        return {
            "updated": True,
            "attempts": next_attempts,
            "backoffSeconds": backoff_seconds,
            "nextRetryAt": _serialize_dt(next_retry_at),
        }


def process_pending_outbox_events(engine: Engine, limit: int = 20) -> dict[str, Any]:
    now = utc_now_naive()

    with engine.connect() as conn:
        due_events = conn.execute(
            select(outbox_events_table.c.id)
            .where(
                and_(
                    outbox_events_table.c.status.in_(["PENDING", "FAILED"]),
                    outbox_events_table.c.nextRetryAt <= now,
                )
            )
            .order_by(outbox_events_table.c.createdAt.asc())
            .limit(limit)
        ).scalars().all()

    results: list[dict[str, Any]] = []
    for event_id in due_events:
        try:
            res = process_outbox_event(engine, event_id)
            results.append(res)
        except Exception as exc:
            failure_info = record_outbox_failure(engine, event_id, str(exc))
            results.append(
                {
                    "eventId": str(event_id),
                    "status": "FAILED",
                    "error": str(exc),
                    **failure_info,
                }
            )

    return {
        "processedCount": len(results),
        "results": results,
    }
