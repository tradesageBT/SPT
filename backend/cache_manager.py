"""
Populates and reads players_cache + picks_cache.
Both are refreshed at most once per day.
"""
import asyncio
import json
import re
from datetime import datetime, timedelta, timezone
from database import db
import fantasycalc_client

CACHE_TTL_HOURS = 24
SKILL_POSITIONS = {"QB", "RB", "WR", "TE"}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _is_stale(last_updated: str | None, hours: int = CACHE_TTL_HOURS) -> bool:
    if not last_updated:
        return True
    try:
        ts = datetime.fromisoformat(last_updated.replace("Z", "+00:00"))
        return datetime.now(timezone.utc) - ts > timedelta(hours=hours)
    except Exception:
        return True


def fmt_key(num_qbs: int = 1, ppr: float = 1.0) -> str:
    """Key for one FantasyCalc scoring format, e.g. '2qb_0.5ppr'."""
    return f"{2 if int(num_qbs) >= 2 else 1}qb_{float(ppr):g}ppr"


def get_cached_players(num_qbs: int | None = None, ppr: float | None = None) -> dict:
    """
    Return {sleeper_id: {name, position, nfl_team, age, fc_value, ...}}.

    With num_qbs/ppr, values come from that scoring format only. Without them
    this reads the shared cache, which holds whichever format refreshed last —
    fine for names and positions, not for a league's values.
    """
    if num_qbs is not None or ppr is not None:
        fmt = fmt_key(num_qbs if num_qbs is not None else 1, ppr if ppr is not None else 1.0)
        try:
            with db() as conn:
                rows = conn.execute(
                    "SELECT * FROM players_cache_fmt WHERE fmt = ?", (fmt,)
                ).fetchall()
            if rows:
                return {r["sleeper_id"]: dict(r) for r in rows}
        except Exception as exc:
            print(f"[CACHE] per-format players unavailable ({exc}); using shared cache")
    with db() as conn:
        rows = conn.execute("SELECT * FROM players_cache").fetchall()
    return {r["sleeper_id"]: dict(r) for r in rows}


def get_cached_picks(num_qbs: int | None = None, ppr: float | None = None) -> dict:
    """Return {pick_key: {season, round, fc_value}}; format-specific when given."""
    if num_qbs is not None or ppr is not None:
        fmt = fmt_key(num_qbs if num_qbs is not None else 1, ppr if ppr is not None else 1.0)
        try:
            with db() as conn:
                rows = conn.execute(
                    "SELECT * FROM picks_cache_fmt WHERE fmt = ?", (fmt,)
                ).fetchall()
            if rows:
                return {r["pick_key"]: dict(r) for r in rows}
        except Exception as exc:
            print(f"[CACHE] per-format picks unavailable ({exc}); using shared cache")
    with db() as conn:
        rows = conn.execute("SELECT * FROM picks_cache").fetchall()
    return {r["pick_key"]: dict(r) for r in rows}


def format_cache_state(num_qbs: int = 1, ppr: float = 1.0) -> str:
    """'missing', 'stale' or 'fresh' for one scoring format's values."""
    try:
        with db() as conn:
            row = conn.execute(
                "SELECT MAX(last_updated) AS last_updated FROM players_cache_fmt WHERE fmt = ?",
                (fmt_key(num_qbs, ppr),),
            ).fetchone()
    except Exception:
        return "missing"
    if not row or not row.get("last_updated"):
        return "missing"
    return "stale" if _is_stale(row["last_updated"]) else "fresh"


def league_values(league_id: str) -> tuple[dict, dict]:
    """
    (players, picks) valued for a synced league's own scoring: its QB count and
    PPR, with TEP applied. Falls back to the shared cache for unknown leagues.
    """
    with db() as conn:
        row = conn.execute(
            "SELECT num_qbs, ppr, tep FROM leagues WHERE sleeper_league_id = ?",
            (league_id,),
        ).fetchone()
    if not row:
        return get_cached_players(), get_cached_picks()
    num_qbs = row.get("num_qbs") or 1
    ppr = row.get("ppr") if row.get("ppr") is not None else 1.0
    players = apply_tep(get_cached_players(num_qbs=num_qbs, ppr=ppr), row.get("tep") or 0)
    return players, get_cached_picks(num_qbs=num_qbs, ppr=ppr)


# FantasyCalc has no TE-premium setting, so TEP is applied here. A TE1 catches
# roughly 80-100 balls, so each 0.5 of TEP adds around 15-20% to his points;
# dynasty value tracks points above replacement, so the lift is scaled to the
# TE's value relative to the TE pool rather than applied flat. 0.30 per point of
# TEP for an elite TE, tapering to nothing for TEs at the bottom of the pool.
TEP_LIFT_PER_POINT = 0.30


def apply_tep(players: dict, tep: float) -> dict:
    """Return a copy of players with TE values raised for a TE-premium league."""
    tep = float(tep or 0)
    if tep <= 0:
        return players
    te_vals = sorted((p.get("fc_value") or 0 for p in players.values() if p.get("position") == "TE"), reverse=True)
    top = te_vals[0] if te_vals else 0
    if top <= 0:
        return players
    out = {}
    for sid, p in players.items():
        if p.get("position") == "TE" and p.get("fc_value"):
            share = min(1.0, max(0.0, p["fc_value"] / top))
            lift = 1.0 + TEP_LIFT_PER_POINT * tep * share
            q = dict(p)
            q["fc_value"] = int(round(p["fc_value"] * lift))
            if q.get("redraft_value"):
                q["redraft_value"] = int(round(q["redraft_value"] * lift))
            out[sid] = q
        else:
            out[sid] = p
    return out


def players_cache_is_stale(ppr: float = 1.0, num_qbs: int = 1) -> bool:
    with db() as conn:
        row = conn.execute(
            "SELECT last_updated, ppr, num_qbs, overall_rank FROM players_cache LIMIT 1"
        ).fetchone()
    if not row:
        return True
    # Refresh if scoring settings changed, TTL expired, or rank columns not yet populated
    if row.get("ppr") != ppr or row.get("num_qbs") != num_qbs:
        return True
    if row.get("overall_rank") is None:
        return True
    return _is_stale(row["last_updated"])


async def refresh_cache(num_qbs: int = 1, ppr: float = 1.0):
    """
    Fetch player values from FantasyCalc and upsert into the local cache.
    Player metadata (name, position, age, nfl_team) comes directly from
    the FC response — this avoids the separate Sleeper /players/nfl call
    which downloads 10MB+ of data and takes 10-30s, causing request
    timeouts on Render's free tier.  Players not ranked by FC (depth
    players, unrostered rookies) are skipped; they fall back to
    "Player {sleeper_id}" display names in the UI.
    """
    now = _now_iso()

    # Fetch dynasty + redraft values in parallel — zero extra latency
    fc_data, fc_redraft = await asyncio.gather(
        fantasycalc_client.get_values(num_qbs=num_qbs, ppr=ppr, is_dynasty=True),
        fantasycalc_client.get_values(num_qbs=num_qbs, ppr=ppr, is_dynasty=False),
    )

    # Build redraft lookups: value, overall rank, positional rank
    redraft_map: dict[str, int] = {}
    redraft_overall_rank_map: dict[str, int] = {}
    redraft_pos_rank_map: dict[str, int] = {}
    _rd_overall = 0
    _rd_pos_counter: dict[str, int] = {}
    for entry in fc_redraft:
        player = entry.get("player", {})
        sid = str(player.get("sleeperId") or "")
        pos = player.get("position", "")
        if sid and pos in SKILL_POSITIONS:
            _rd_overall += 1
            _rd_pos_counter[pos] = _rd_pos_counter.get(pos, 0) + 1
            redraft_map[sid] = entry.get("value", 0)
            redraft_overall_rank_map[sid] = _rd_overall
            redraft_pos_rank_map[sid] = _rd_pos_counter[pos]

    player_rows: list[dict] = []
    picks_rows: list[dict] = []
    _FP_PATTERN = re.compile(r"^FP_(\d{4})_(\d)$")
    pos_rank_counter: dict[str, int] = {}
    overall_rank_counter = 0

    for entry in fc_data:
        value = entry.get("value", 0)
        player = entry.get("player", {})
        position = player.get("position", "")
        sleeper_id = str(player.get("sleeperId") or "")

        if position == "PICK":
            m = _FP_PATTERN.match(sleeper_id)
            if m:
                season, rnd = int(m.group(1)), int(m.group(2))
                picks_rows.append({
                    "pick_key": f"{season}_{rnd}",
                    "season": season,
                    "round": rnd,
                    "subtype": "MID",
                    "fc_value": value,
                    "last_updated": now,
                })
        elif sleeper_id and position in SKILL_POSITIONS:
            pos_rank_counter[position] = pos_rank_counter.get(position, 0) + 1
            overall_rank_counter += 1
            player_rows.append({
                "sleeper_id": sleeper_id,
                "name": player.get("name", ""),
                "position": position,
                "nfl_team": player.get("nflTeamAbbr", ""),
                "age": player.get("age"),
                "years_exp": None,
                "fc_value": value,
                "redraft_value": redraft_map.get(sleeper_id, 0),
                "overall_rank": overall_rank_counter,
                "pos_rank": pos_rank_counter[position],
                "redraft_overall_rank": redraft_overall_rank_map.get(sleeper_id),
                "redraft_pos_rank": redraft_pos_rank_map.get(sleeper_id),
                "ppr": ppr,
                "num_qbs": num_qbs,
                "last_updated": now,
            })

    with db() as conn:
        conn.executemany(
            """
            INSERT INTO players_cache
                (sleeper_id, name, position, nfl_team, age, years_exp, fc_value, redraft_value,
                 overall_rank, pos_rank, redraft_overall_rank, redraft_pos_rank, ppr, num_qbs, last_updated)
            VALUES
                (:sleeper_id, :name, :position, :nfl_team, :age, :years_exp, :fc_value, :redraft_value,
                 :overall_rank, :pos_rank, :redraft_overall_rank, :redraft_pos_rank, :ppr, :num_qbs, :last_updated)
            ON CONFLICT(sleeper_id) DO UPDATE SET
                name=excluded.name, position=excluded.position, nfl_team=excluded.nfl_team,
                age=excluded.age, years_exp=excluded.years_exp, fc_value=excluded.fc_value,
                redraft_value=excluded.redraft_value, overall_rank=excluded.overall_rank,
                pos_rank=excluded.pos_rank, redraft_overall_rank=excluded.redraft_overall_rank,
                redraft_pos_rank=excluded.redraft_pos_rank,
                ppr=excluded.ppr, num_qbs=excluded.num_qbs, last_updated=excluded.last_updated
            """,
            player_rows,
        )
        conn.executemany(
            """
            INSERT INTO picks_cache
                (pick_key, season, round, subtype, fc_value, last_updated)
            VALUES
                (:pick_key, :season, :round, :subtype, :fc_value, :last_updated)
            ON CONFLICT(pick_key) DO UPDATE SET
                fc_value=excluded.fc_value, last_updated=excluded.last_updated
            """,
            picks_rows,
        )

    fmt = fmt_key(num_qbs, ppr)
    try:
        with db() as conn:
            conn.executemany(
                """
                INSERT INTO players_cache_fmt
                    (fmt, sleeper_id, name, position, nfl_team, age, years_exp, fc_value, redraft_value,
                     overall_rank, pos_rank, redraft_overall_rank, redraft_pos_rank, ppr, num_qbs, last_updated)
                VALUES
                    (:fmt, :sleeper_id, :name, :position, :nfl_team, :age, :years_exp, :fc_value, :redraft_value,
                     :overall_rank, :pos_rank, :redraft_overall_rank, :redraft_pos_rank, :ppr, :num_qbs, :last_updated)
                ON CONFLICT(fmt, sleeper_id) DO UPDATE SET
                    name=excluded.name, position=excluded.position, nfl_team=excluded.nfl_team,
                    age=excluded.age, years_exp=excluded.years_exp, fc_value=excluded.fc_value,
                    redraft_value=excluded.redraft_value, overall_rank=excluded.overall_rank,
                    pos_rank=excluded.pos_rank, redraft_overall_rank=excluded.redraft_overall_rank,
                    redraft_pos_rank=excluded.redraft_pos_rank,
                    ppr=excluded.ppr, num_qbs=excluded.num_qbs, last_updated=excluded.last_updated
                """,
                [{**r, "fmt": fmt} for r in player_rows],
            )
            # Players FantasyCalc no longer ranks would otherwise keep a value
            # from an old refresh forever. Skipped on an empty response so a
            # FantasyCalc hiccup can't wipe the format.
            if player_rows:
                conn.execute(
                    "DELETE FROM players_cache_fmt WHERE fmt = ? AND last_updated <> ?",
                    (fmt, now),
                )
            conn.executemany(
                """
                INSERT INTO picks_cache_fmt
                    (fmt, pick_key, season, round, subtype, fc_value, last_updated)
                VALUES
                    (:fmt, :pick_key, :season, :round, :subtype, :fc_value, :last_updated)
                ON CONFLICT(fmt, pick_key) DO UPDATE SET
                    fc_value=excluded.fc_value, last_updated=excluded.last_updated
                """,
                [{**r, "fmt": fmt} for r in picks_rows],
            )
    except Exception as exc:
        print(f"[CACHE] per-format write failed for {fmt} ({exc}); shared cache still updated")

    return {"players": len(player_rows), "picks": len(picks_rows)}


def resolve_pick_value(picks_cache: dict, season: str | int, round_num: int) -> int:
    """
    Map a Sleeper pick (season + round) to its FC value.
    Key format is "{year}_{round}" matching FP_{year}_{round} from FC.
    """
    season = int(season)
    rnd = int(round_num)
    key = f"{season}_{rnd}"
    if key in picks_cache:
        return picks_cache[key]["fc_value"]

    # Fallback: find nearest year we have, then rough guess by round
    same_round = [v["fc_value"] for v in picks_cache.values() if v["round"] == rnd]
    if same_round:
        return int(sum(same_round) / len(same_round))

    fallback = {1: 3000, 2: 1500, 3: 1000, 4: 800}
    return fallback.get(rnd, 500)
