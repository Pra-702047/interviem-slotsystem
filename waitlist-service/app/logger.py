import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import insert
from sqlalchemy.engine import Connection

from app.config import settings
from app.db import notification_logs_table


def utc_now_naive() -> datetime:
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    # Match PostgreSQL TIMESTAMP(3) millisecond precision used by Prisma.
    return now.replace(microsecond=(now.microsecond // 1000) * 1000)


def write_waitlist_notification(
    conn: Connection,
    *,
    recipient_email: str,
    subject: str,
    message: str,
    metadata: dict[str, Any] | None = None,
) -> None:
    now = utc_now_naive()

    conn.execute(
        insert(notification_logs_table).values(
            id=uuid.uuid4(),
            channel="WAITLIST_ASSIGNMENT",
            recipientEmail=recipient_email,
            subject=subject,
            message=message,
            metadata=metadata,
            createdAt=now,
        )
    )

    log_path = Path(settings.notification_log_path)
    log_path.parent.mkdir(parents=True, exist_ok=True)
    entry = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "channel": "WAITLIST_ASSIGNMENT",
        "recipientEmail": recipient_email,
        "subject": subject,
        "message": message,
        "metadata": metadata,
    }
    with log_path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(entry) + "\n")
    print(f"[WAITLIST NOTIFICATION] {recipient_email}: {message}", flush=True)
