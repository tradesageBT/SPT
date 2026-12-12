"""
Usage rates from nflverse: target share, carry share, snap share, Vegas totals.

Why this exists: every projection in the app so far is somebody else's points
estimate — Sleeper's `pts_ppr`, ESPN's ranks. Points are an output. For cash
games the question is floor, and floor is an *input* question: a receiver with
a 28% target share on a team implied for 26 points has one; a receiver who put
up 18 last week on two deep balls does not. None of that signal survives in a
points column, so it has to come from usage.

Deliberately not DFS-specific. Nothing here imports the optimizer, and the same
rates are what the weekly lineup optimizer and the waiver assistant would want.

Data: nflverse-data releases and nflverse/nfldata, CC BY 4.0. The FTN charting
release is CC BY-SA 4.0 and is NOT used here, so nothing in this repo inherits
a share-alike obligation.

Parsed with the stdlib `csv` module on purpose — these files are 2-6 MB and
read once every six hours, which is not worth adding pandas to a Render free
tier for.
"""
import csv
import gzip
import io
import logging
import time

import httpx

import draft_values

log = logging.getLogger(__name__)

BASE_RELEASE = "https://github.com/nflverse/nflverse-data/releases/download"
GAMES_URL = "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv"
IDS_URL = "https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_playerids.csv"

TIMEOUT = 60.0

# Same shape as projections.py: successes hold for the full TTL, failures
# expire in a minute so one bad fetch doesn't poison the cache for six hours.
SEASON_TTL = 6 * 3600      # the weekly releases rebuild roughly once a week
IDS_TTL = 24 * 3600
FAIL_TTL = 60

_cache: dict[tuple, tuple[float, object]] = {}

# nflverse writes R's missing values as a literal NA. Reading that as 0.0 would
# be a silent data corruption: a week with no recorded target share would drag
# a player's mean down instead of being skipped.
_MISSING = {"", "na", "n/a", "null", "none", "nan"}


def _num(row, key):
    """float or None — never 0.0 for a missing value."""
    if not isinstance(row, dict):
        return None
    raw = (row.get(key) or "").strip()
    if raw.lower() in _MISSING:
        return None
    try:
        val = float(raw)
    except (TypeError, ValueError):
        return None
    return None if val != val else val      # NaN never equals itself


def _int(row, key):
    val = _num(row, key)
    return None if val is None else int(val)


async def _fetch_csv(url: str) -> list[dict]:
    """
    CSV rows as dicts. [] on any failure — callers must never see an exception.

    Seam for the tests: they monkeypatch this to read a committed fixture, so
    nothing below it ever touches the network under pytest.
    """
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=True) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            body = resp.content
        if url.endswith(".gz"):
            body = gzip.decompress(body)
        text = body.decode("utf-8-sig", errors="replace")
        return list(csv.DictReader(io.StringIO(text)))
    except Exception as exc:                                  # noqa: BLE001
        log.warning("nflverse fetch failed: %s (%s)", url, exc)
        return []


async def _cached(key: tuple, ttl: float, loader):
    hit = _cache.get(key)
    if hit and (time.time() - hit[0]) < ttl:
        return hit[1]
    data = await loader()
    marker = time.time() if data else (time.time() - ttl + FAIL_TTL)
    _cache[key] = (marker, data)
    return data


def clear_cache() -> None:
    _cache.clear()


# ── fetchers ──────────────────────────────────────────────────────────────────

async def player_weeks(season: int) -> dict:
    """{gsis_id: {week: row}} — one row per player per game played."""
    async def load():
        url = f"{BASE_RELEASE}/stats_player/stats_player_week_{int(season)}.csv"
        out: dict[str, dict] = {}
        for row in await _fetch_csv(url):
            pid, week = (row.get("player_id") or "").strip(), _int(row, "week")
            if not pid or week is None:
                continue
            out.setdefault(pid, {})[week] = row
        return out
    return await _cached(("player_weeks", int(season)), SEASON_TTL, load)


async def team_weeks(season: int) -> dict:
    """{(team, week): row} — the denominators for carry and target share."""
    async def load():
        url = f"{BASE_RELEASE}/stats_team/stats_team_week_{int(season)}.csv"
        out: dict[tuple, dict] = {}
        for row in await _fetch_csv(url):
            team, week = (row.get("team") or "").strip(), _int(row, "week")
            if not team or week is None:
                continue
            out[(team, week)] = row
        return out
    return await _cached(("team_weeks", int(season)), SEASON_TTL, load)


async def snap_counts(season: int) -> dict:
    """
    {(pfr_id, week): row}.

    Keyed on the PFR id because this release carries no gsis_id — joining it to
    anything else goes through the crosswalk in player_ids(), not name matching.
    """
    async def load():
        url = f"{BASE_RELEASE}/snap_counts/snap_counts_{int(season)}.csv"
        out: dict[tuple, dict] = {}
        for row in await _fetch_csv(url):
            pfr, week = (row.get("pfr_player_id") or "").strip(), _int(row, "week")
            if not pfr or week is None:
                continue
            out[(pfr, week)] = row
        return out
    return await _cached(("snap_counts", int(season)), SEASON_TTL, load)


async def games(season: int) -> dict:
    """
    {(team, week): {...}} — one entry per TEAM per week, so both sides of a
    game are addressable without knowing who was home.

    `spread_line` is carried through with its upstream sign. See
    implied_totals() for the convention and the test that pins it.
    """
    async def load():
        rows = await _fetch_csv(GAMES_URL)
        out: dict[tuple, dict] = {}
        for row in rows:
            if (row.get("season") or "").strip() != str(int(season)):
                continue
            week = _int(row, "week")
            home = (row.get("home_team") or "").strip()
            away = (row.get("away_team") or "").strip()
            if week is None or not home or not away:
                continue
            common = {
                "game_id": (row.get("game_id") or "").strip(),
                "week": week,
                "spread_line": _num(row, "spread_line"),
                "total_line": _num(row, "total_line"),
                "roof": (row.get("roof") or "").strip(),
                "gameday": (row.get("gameday") or "").strip(),
            }
            out[(home, week)] = {**common, "team": home, "opponent": away, "home": True}
            out[(away, week)] = {**common, "team": away, "opponent": home, "home": False}
        return out
    return await _cached(("games", int(season)), SEASON_TTL, load)


async def player_ids() -> dict:
    """
    {gsis_id: {sleeper_id, pfr_id, espn_id, name, merge_name, position, team}}.

    This is the join that makes the rest work: nflverse stats are keyed by gsis,
    snap counts by PFR id, and the app's own rosters by Sleeper id. Without the
    crosswalk the only bridge is fuzzy name matching, which quietly mangles
    suffixes and apostrophes.
    """
    async def load():
        out: dict[str, dict] = {}
        for row in await _fetch_csv(IDS_URL):
            gsis = (row.get("gsis_id") or "").strip()
            if not gsis:
                continue
            out[gsis] = {
                "gsis_id": gsis,
                "sleeper_id": (row.get("sleeper_id") or "").strip() or None,
                "pfr_id": (row.get("pfr_id") or "").strip() or None,
                "espn_id": (row.get("espn_id") or "").strip() or None,
                "name": (row.get("name") or "").strip(),
                "merge_name": (row.get("merge_name") or "").strip(),
                "position": draft_values.norm_pos(row.get("position") or ""),
                "team": (row.get("team") or "").strip(),
            }
        return out
    return await _cached(("player_ids",), IDS_TTL, load)


async def sleeper_index() -> dict:
    """{sleeper_id: gsis_id} — the reverse of the crosswalk."""
    ids = await player_ids()
    return {v["sleeper_id"]: k for k, v in ids.items() if v.get("sleeper_id")}


# ── derived usage ─────────────────────────────────────────────────────────────

def _mean(rows, key):
    vals = [v for v in (_num(r, key) for r in rows) if v is not None]
    return (sum(vals) / len(vals)) if vals else None


def _sum(rows, key):
    vals = [v for v in (_num(r, key) for r in rows) if v is not None]
    return sum(vals) if vals else None


def _per(numerator, denominator):
    if numerator is None or not denominator:
        return None
    return numerator / denominator


async def usage_profile(season: int, week: int, lookback: int = 4) -> dict:
    """
    {gsis_id: {...usage rates...}} for the games leading up to `week`.

    The window is the `lookback` most recent weeks the player actually has a
    stat line for, strictly before `week` — NOT the last `lookback` calendar
    weeks. A bye or an inactive week would otherwise enter the average as a
    zero and halve a healthy starter's target share. The cost of that choice is
    that a player returning from four weeks out is averaged against stale
    football, which is what `games` and `weeks` are in the output for.

    A player with no stat line at all in a week is treated as not having
    played. A snap-but-no-touch week is invisible to this file; snap share for
    such a week is simply not counted.

    Every rate is None rather than 0.0 when there is no evidence for it, so a
    caller can tell "did not get the ball" from "we do not know".
    """
    week, lookback = int(week), max(1, int(lookback))
    players = await player_weeks(season)
    teams = await team_weeks(season)
    snaps = await snap_counts(season)
    ids = await player_ids()

    out: dict[str, dict] = {}
    for gsis, by_week in players.items():
        weeks = sorted((w for w in by_week if w < week), reverse=True)[:lookback]
        if not weeks:
            continue
        weeks.sort()
        rows = [by_week[w] for w in weeks]
        latest = by_week[weeks[-1]]
        meta = ids.get(gsis) or {}

        # Summed, not a mean of weekly ratios: a 2-carry cameo should not weigh
        # the same as a 20-carry workhorse game.
        player_carries = _sum(rows, "carries")
        team_carries = 0.0
        team_seen = False
        for wk, row in zip(weeks, rows):
            trow = teams.get(((row.get("team") or "").strip(), wk))
            val = _num(trow, "carries") if trow else None
            if val is not None:
                team_carries += val
                team_seen = True

        pfr = meta.get("pfr_id")
        snap_rows = [snaps[(pfr, w)] for w in weeks if pfr and (pfr, w) in snaps]

        targets = _sum(rows, "targets")
        carries = player_carries

        out[gsis] = {
            "gsis_id": gsis,
            "sleeper_id": meta.get("sleeper_id"),
            "pfr_id": pfr,
            "name": (latest.get("player_display_name") or meta.get("name") or "").strip(),
            "position": draft_values.norm_pos(latest.get("position") or meta.get("position") or ""),
            "team": (latest.get("team") or "").strip(),
            "games": len(rows),
            "weeks": weeks,
            "target_share": _mean(rows, "target_share"),
            "air_yards_share": _mean(rows, "air_yards_share"),
            "wopr": _mean(rows, "wopr"),
            "racr": _mean(rows, "racr"),
            "carry_share": (player_carries / team_carries
                            if team_seen and team_carries > 0 and player_carries is not None
                            else None),
            "snap_share": _mean(snap_rows, "offense_pct") if snap_rows else None,
            "targets_pg": _per(targets, len(rows)),
            "carries_pg": _per(carries, len(rows)),
            "rec_yds_pg": _per(_sum(rows, "receiving_yards"), len(rows)),
            "rush_yds_pg": _per(_sum(rows, "rushing_yards"), len(rows)),
            "rec_epa_pp": _per(_sum(rows, "receiving_epa"), targets),
            "rush_epa_pp": _per(_sum(rows, "rushing_epa"), carries),
        }
    return out


async def implied_totals(season: int, week: int) -> dict:
    """
    {team: {implied, total, spread, home, opponent, roof, game_id}} for `week`.

    Sign convention, pinned empirically against the moneylines rather than
    taken from memory: a POSITIVE `spread_line` means the HOME team is favored.
    Checked over the whole committed fixture — 45 games, 45 agreements with the
    moneyline favorite, 0 disagreements — and test_nflverse.py re-runs that
    check so an upstream flip fails loudly instead of silently inverting every
    game environment in the model.

        implied(home) = total/2 + spread/2
        implied(away) = total/2 - spread/2

    A game whose line is not posted yet yields no entry at all. Guessing a
    league-average total there would hand the optimizer a confident number for
    a game nobody has priced.
    """
    week = int(week)
    out: dict[str, dict] = {}
    for (team, wk), row in (await games(season)).items():
        if wk != week:
            continue
        total, spread = row.get("total_line"), row.get("spread_line")
        if total is None or spread is None:
            continue
        edge = (spread / 2.0) if row.get("home") else (-spread / 2.0)
        out[team] = {
            "team": team,
            "implied": round(total / 2.0 + edge, 2),
            "total": total,
            "spread": spread,
            "home": bool(row.get("home")),
            "opponent": row.get("opponent", ""),
            "roof": row.get("roof", ""),
            "game_id": row.get("game_id", ""),
        }
    return out
