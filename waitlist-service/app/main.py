import asyncio
import uuid
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel
from sqlalchemy.engine import Engine

from app.config import settings
from app.db import engine as default_engine
from app.services.waitlist_service import (
    get_candidate_waitlist_status,
    join_waitlist,
    leave_waitlist,
    list_waitlist_entries,
    process_outbox_event,
    process_pending_outbox_events,
)
from app.worker import run_outbox_worker


class CandidateRequest(BaseModel):
    candidateId: uuid.UUID


class ProcessEventRequest(BaseModel):
    eventId: uuid.UUID


def verify_internal_api_key(
    x_internal_api_key: str | None = Header(default=None, alias="X-Internal-Api-Key"),
) -> None:
    if not x_internal_api_key or x_internal_api_key != settings.internal_api_key:
        raise HTTPException(status_code=401, detail="Invalid or missing internal API key")


def create_app(db_engine: Engine = default_engine, start_worker: bool = True) -> FastAPI:
    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        if not start_worker:
            yield
            return
        stop_event = asyncio.Event()
        worker_task = asyncio.create_task(run_outbox_worker(db_engine, stop_event))
        try:
            yield
        finally:
            stop_event.set()
            await worker_task

    application = FastAPI(
        title="Interview Waitlist Service",
        version="1.0.0",
        description="FastAPI + SQLAlchemy Core FIFO waitlist and durable PostgreSQL outbox worker.",
        lifespan=lifespan,
    )

    @application.get("/health")
    def health():
        return {"status": "ok", "service": "waitlist-service"}

    @application.post(
        "/internal/waitlist/join",
        status_code=201,
        dependencies=[Depends(verify_internal_api_key)],
    )
    def api_join_waitlist(payload: CandidateRequest):
        return join_waitlist(db_engine, payload.candidateId)

    @application.post("/internal/waitlist/leave", dependencies=[Depends(verify_internal_api_key)])
    def api_leave_waitlist(payload: CandidateRequest):
        return leave_waitlist(db_engine, payload.candidateId)

    @application.get(
        "/internal/waitlist/status/{candidate_id}",
        dependencies=[Depends(verify_internal_api_key)],
    )
    def api_waitlist_status(candidate_id: uuid.UUID):
        return get_candidate_waitlist_status(db_engine, candidate_id)

    @application.get("/internal/waitlist", dependencies=[Depends(verify_internal_api_key)])
    def api_list_waitlist():
        return list_waitlist_entries(db_engine)

    @application.post("/internal/events/process", dependencies=[Depends(verify_internal_api_key)])
    def api_process_event(payload: ProcessEventRequest):
        return process_outbox_event(db_engine, payload.eventId)

    @application.post(
        "/internal/events/process-pending",
        dependencies=[Depends(verify_internal_api_key)],
    )
    def api_process_pending():
        return process_pending_outbox_events(db_engine)

    return application


app = create_app()
