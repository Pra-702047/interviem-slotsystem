import asyncio
import logging

from sqlalchemy.engine import Engine

from app.config import settings
from app.services.waitlist_service import process_pending_outbox_events

logger = logging.getLogger("waitlist.worker")


async def run_outbox_worker(engine: Engine, stop_event: asyncio.Event) -> None:
    logger.info(
        "Outbox worker started (poll interval: %.1fs)",
        settings.worker_poll_interval_seconds,
    )
    while not stop_event.is_set():
        try:
            summary = await asyncio.to_thread(process_pending_outbox_events, engine)
            if summary["processedCount"] > 0:
                logger.info("Processed %d pending outbox event(s)", summary["processedCount"])
        except Exception as exc:
            logger.exception("Outbox worker iteration failed: %s", exc)

        try:
            await asyncio.wait_for(
                stop_event.wait(),
                timeout=settings.worker_poll_interval_seconds,
            )
        except TimeoutError:
            pass
