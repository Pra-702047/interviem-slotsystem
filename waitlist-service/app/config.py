from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5434/interview_scheduling"
    internal_api_key: str = "change-me-in-env"
    port: int = 8000
    worker_poll_interval_seconds: float = 3.0
    notification_log_path: str = "logs/notifications.log"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


def normalize_sqlalchemy_url(raw_url: str) -> str:
    # Remove Prisma-specific ?schema=public query parameter if supplied.
    url = raw_url.split("?")[0]
    if url.startswith("postgresql://"):
        return url.replace("postgresql://", "postgresql+psycopg://", 1)
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+psycopg://", 1)
    return url


settings = Settings()
