"""
Simple event logging to Postgres.
All writes are fire-and-forget — never raise, never block a request.
"""
import traceback
from database import db

# Query parameters whose values must never be stored. Matched case-insensitively
# as substrings, so e.g. "espn_s2" and "access_token" are both caught.
_SENSITIVE_PARAM_PARTS = ("espn_s2", "swid", "token", "secret", "password", "code", "state", "api_key", "apikey", "cookie", "auth")


def redact_query(query_params) -> str | None:
    """Render query params for logging with sensitive values replaced."""
    items = list(query_params.multi_items()) if hasattr(query_params, "multi_items") else list(query_params)
    if not items:
        return None
    out = []
    for k, v in items:
        if any(part in k.lower() for part in _SENSITIVE_PARAM_PARTS):
            v = "[redacted]"
        out.append(f"{k}={v}")
    return "&".join(out)


def log(event: str, data: dict | None = None, ip: str | None = None):
    try:
        with db() as conn:
            conn.execute(
                """
                INSERT INTO events (event, data, ip, created_at)
                VALUES (?, ?, ?, NOW())
                """,
                (event, __import__("json").dumps(data or {}), ip),
            )
    except Exception:
        traceback.print_exc()  # print but never crash the caller


def init_events_table():
    try:
        with db() as conn:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS events (
                    id         SERIAL PRIMARY KEY,
                    event      TEXT NOT NULL,
                    data       TEXT,
                    ip         TEXT,
                    created_at TIMESTAMPTZ DEFAULT NOW()
                )
            """)
    except Exception:
        traceback.print_exc()
