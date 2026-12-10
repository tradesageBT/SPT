import os
import re
from contextlib import contextmanager
import psycopg2
import psycopg2.extras

DATABASE_URL = os.environ.get("DATABASE_URL", "").replace("postgres://", "postgresql://", 1)


class _Result:
    """Thin wrapper so callers can do .fetchall() / .fetchone() like sqlite3."""
    def __init__(self, cur):
        self._cur = cur

    def fetchall(self):
        rows = self._cur.fetchall()
        return [dict(r) for r in rows] if rows else []

    def fetchone(self):
        row = self._cur.fetchone()
        return dict(row) if row else None


class _Conn:
    """Makes psycopg2 look like sqlite3 so router code needs zero changes."""
    def __init__(self, conn):
        self._conn = conn

    @staticmethod
    def _adapt(sql):
        # sqlite3 positional: ? → %s
        # sqlite3 named:      :foo → %(foo)s
        sql = re.sub(r':(\w+)', r'%(\1)s', sql)
        sql = sql.replace("?", "%s")
        return sql

    def execute(self, sql, params=()):
        cur = self._conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute(self._adapt(sql), params)
        return _Result(cur)

    def executemany(self, sql, params_seq):
        cur = self._conn.cursor()
        cur.executemany(self._adapt(sql), params_seq)
        return _Result(cur)

    def executescript(self, sql):
        cur = self._conn.cursor()
        for stmt in sql.split(";"):
            stmt = stmt.strip()
            if stmt:
                cur.execute(stmt)  # schema SQL — no param substitution needed

    def commit(self):
        self._conn.commit()

    def rollback(self):
        self._conn.rollback()

    def close(self):
        self._conn.close()


@contextmanager
def db():
    # Without a timeout a DB hiccup blocks on the OS TCP timeout (~2 min). The
    # auction room endpoints are polled every few seconds by several clients, so
    # a hang there stalls everyone, not just the caller.
    conn = psycopg2.connect(DATABASE_URL, connect_timeout=5)
    wrapped = _Conn(conn)
    try:
        yield wrapped
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db():
    with db() as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS players_cache (
                sleeper_id      TEXT PRIMARY KEY,
                name            TEXT,
                position        TEXT,
                nfl_team        TEXT,
                age             REAL,
                years_exp       INTEGER,
                fc_value        INTEGER DEFAULT 0,
                ppr             REAL DEFAULT 1.0,
                num_qbs         INTEGER DEFAULT 1,
                last_updated    TEXT
            );

            ALTER TABLE players_cache ADD COLUMN IF NOT EXISTS ppr REAL DEFAULT 1.0;
            ALTER TABLE players_cache ADD COLUMN IF NOT EXISTS num_qbs INTEGER DEFAULT 1;

            CREATE TABLE IF NOT EXISTS picks_cache (
                pick_key        TEXT PRIMARY KEY,
                season          INTEGER,
                round           INTEGER,
                subtype         TEXT,
                fc_value        INTEGER DEFAULT 0,
                last_updated    TEXT
            );

            CREATE TABLE IF NOT EXISTS leagues (
                sleeper_league_id   TEXT PRIMARY KEY,
                league_name         TEXT,
                season              TEXT,
                scoring_settings    TEXT,
                roster_positions    TEXT,
                num_qbs             INTEGER DEFAULT 1,
                ppr                 REAL DEFAULT 1.0,
                tep                 REAL DEFAULT 0.0,
                last_synced_at      TEXT
            );

            ALTER TABLE leagues ADD COLUMN IF NOT EXISTS ppr REAL DEFAULT 1.0;
            ALTER TABLE leagues ADD COLUMN IF NOT EXISTS tep REAL DEFAULT 0.0;

            CREATE TABLE IF NOT EXISTS teams (
                id                      SERIAL PRIMARY KEY,
                sleeper_league_id       TEXT NOT NULL,
                roster_id               INTEGER NOT NULL,
                owner_id                TEXT,
                display_name            TEXT,
                avatar                  TEXT,
                total_value             INTEGER DEFAULT 0,
                player_value            INTEGER DEFAULT 0,
                pick_value              INTEGER DEFAULT 0,
                starter_value           INTEGER DEFAULT 0,
                bench_value             INTEGER DEFAULT 0,
                positional_breakdown    TEXT,
                positional_surplus      TEXT,
                contention_score        REAL DEFAULT 0.5,
                roster_data             TEXT,
                computed_at             TEXT,
                UNIQUE(sleeper_league_id, roster_id)
            );

            ALTER TABLE teams ADD COLUMN IF NOT EXISTS positional_need TEXT;
            ALTER TABLE teams ADD COLUMN IF NOT EXISTS contention_category TEXT;
            ALTER TABLE teams ADD COLUMN IF NOT EXISTS positional_rank TEXT;
            ALTER TABLE teams ADD COLUMN IF NOT EXISTS wins INTEGER DEFAULT 0;
            ALTER TABLE teams ADD COLUMN IF NOT EXISTS losses INTEGER DEFAULT 0;
            ALTER TABLE teams ADD COLUMN IF NOT EXISTS ties INTEGER DEFAULT 0;
            ALTER TABLE teams ADD COLUMN IF NOT EXISTS fpts REAL DEFAULT 0;
            ALTER TABLE teams ADD COLUMN IF NOT EXISTS redraft_starter_value INTEGER DEFAULT 0;
            ALTER TABLE players_cache ADD COLUMN IF NOT EXISTS redraft_value INTEGER DEFAULT 0;
            ALTER TABLE players_cache ADD COLUMN IF NOT EXISTS overall_rank INTEGER DEFAULT NULL;
            ALTER TABLE players_cache ADD COLUMN IF NOT EXISTS pos_rank INTEGER DEFAULT NULL;
            ALTER TABLE players_cache ADD COLUMN IF NOT EXISTS redraft_overall_rank INTEGER DEFAULT NULL;
            ALTER TABLE players_cache ADD COLUMN IF NOT EXISTS redraft_pos_rank INTEGER DEFAULT NULL;

            CREATE TABLE IF NOT EXISTS yahoo_tokens (
                id              INTEGER PRIMARY KEY DEFAULT 1,
                access_token    TEXT,
                refresh_token   TEXT,
                expires_at      TEXT
            );

            ALTER TABLE yahoo_tokens ADD COLUMN IF NOT EXISTS session_id TEXT;
            CREATE UNIQUE INDEX IF NOT EXISTS yahoo_tokens_session_id_idx ON yahoo_tokens(session_id);
        """)

    # Values per scoring format. players_cache/picks_cache hold one format at a
    # time, so two leagues with different PPR or QB settings kept overwriting each
    # other and a league could be valued with the other league's numbers. These
    # tables keep every format side by side, keyed by cache_manager.fmt_key().
    try:
        with db() as conn:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS players_cache_fmt (
                    fmt                  TEXT NOT NULL,
                    sleeper_id           TEXT NOT NULL,
                    name                 TEXT,
                    position             TEXT,
                    nfl_team             TEXT,
                    age                  REAL,
                    years_exp            INTEGER,
                    fc_value             INTEGER DEFAULT 0,
                    redraft_value        INTEGER DEFAULT 0,
                    overall_rank         INTEGER,
                    pos_rank             INTEGER,
                    redraft_overall_rank INTEGER,
                    redraft_pos_rank     INTEGER,
                    ppr                  REAL,
                    num_qbs              INTEGER,
                    last_updated         TEXT,
                    PRIMARY KEY (fmt, sleeper_id)
                );

                CREATE TABLE IF NOT EXISTS picks_cache_fmt (
                    fmt             TEXT NOT NULL,
                    pick_key        TEXT NOT NULL,
                    season          INTEGER,
                    round           INTEGER,
                    subtype         TEXT,
                    fc_value        INTEGER DEFAULT 0,
                    last_updated    TEXT,
                    PRIMARY KEY (fmt, pick_key)
                );
            """)
    except Exception as exc:
        print(f"[STARTUP] per-format value tables unavailable ({exc}); using the shared cache")

    # Shared auction rooms. Deliberately isolated in its own transaction and
    # try/except: init_db() runs at startup and a raise here would stop the whole
    # app from booting, taking down features that have nothing to do with this.
    try:
        with db() as conn:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS auction_rooms (
                    code            TEXT PRIMARY KEY,
                    settings        TEXT,
                    created_at      TEXT
                );

                CREATE TABLE IF NOT EXISTS auction_picks (
                    id              SERIAL PRIMARY KEY,
                    room_code       TEXT NOT NULL,
                    sleeper_id      TEXT,
                    name            TEXT,
                    position        TEXT,
                    nfl_team        TEXT,
                    auction_value   INTEGER DEFAULT 0,
                    price           INTEGER DEFAULT 0,
                    team            INTEGER DEFAULT 0,
                    created_at      TEXT
                );

                CREATE INDEX IF NOT EXISTS auction_picks_room_idx ON auction_picks(room_code);

                -- Redraft league snapshots. A separate table rather than a mode
                -- column on `teams`, so no dynasty query can ever pick these up.
                CREATE TABLE IF NOT EXISTS redraft_snapshots (
                    league_id       TEXT PRIMARY KEY,
                    league_name     TEXT,
                    profiles        TEXT,
                    settings        TEXT,
                    computed_at     TEXT
                );

                ALTER TABLE auction_rooms ADD COLUMN IF NOT EXISTS nominated TEXT;
            """)
    except Exception as exc:
        print(f"[STARTUP] auction room tables unavailable ({exc}); shared rooms disabled")
