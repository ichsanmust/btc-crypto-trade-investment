from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Env(BaseSettings):
    """Only the four values that must exist before the database is reachable.
    Telegram token and chat id live in the settings table (Setting page), never here."""
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "sqlite:///data/app.db"
    app_host: str = "127.0.0.1"
    app_port: int = 8002
    cookie_secure: bool = False


@lru_cache
def get_env() -> Env:
    return Env()
