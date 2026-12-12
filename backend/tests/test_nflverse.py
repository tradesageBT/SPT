"""
nflverse usage layer: parsing, derived rates, and the Vegas sign convention.

The expected numbers below are transcribed by hand out of the committed
fixture, not computed through the module — the point is to catch the module
being wrong, so the two must not share arithmetic.

Nothing here touches the network: `_fetch_csv` is the single seam and every
test replaces it.
"""
import csv
import gzip
import os
import time

import httpx
import pytest

import nflverse

# Captured before the autouse fixture swaps it out, so the real fetcher itself
# can still be exercised.
_REAL_FETCH = nflverse._fetch_csv


FIXTURES = os.path.join(os.path.dirname(__file__), "fixtures", "nflverse")

_FILE_FOR = (
    ("stats_player_week", "stats_player_week.csv"),
    ("stats_team_week", "stats_team_week.csv"),
    ("snap_counts", "snap_counts.csv"),
    ("nfldata/master/data/games.csv", "games.csv"),
    ("db_playerids.csv", "player_ids.csv"),
)


def _read(name):
    with open(os.path.join(FIXTURES, name), newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    """Every test runs against the fixture; a stray real URL raises."""
    calls = []

    async def fake_fetch(url):
        calls.append(url)
        for marker, name in _FILE_FOR:
            if marker in url:
                return _read(name)
        raise AssertionError(f"unexpected nflverse URL: {url}")

    monkeypatch.setattr(nflverse, "_fetch_csv", fake_fetch)
    nflverse.clear_cache()
    yield calls
    nflverse.clear_cache()


# ── identities in the fixture ────────────────────────────────────────────────

JEFFERSON = "00-0036322"     # MIN WR, a stat line in all of weeks 9-13
MASON = "00-0037525"         # MIN RB
CHASE_BROWN = "00-0038597"   # CIN RB
HIGGINS = "00-0036410"       # CIN WR, weeks 9-11 only


# ── derived usage ────────────────────────────────────────────────────────────

async def test_target_share_is_the_mean_of_the_window():
    """Weeks 10-13 for a player with a stat line in every one of them."""
    weekly = [0.433333333333333, 0.209302325581395,
              0.464285714285714, 0.487179487179487]
    prof = (await nflverse.usage_profile(2026, 14))[JEFFERSON]
    assert prof["games"] == 4
    assert prof["weeks"] == [10, 11, 12, 13]
    assert prof["target_share"] == pytest.approx(sum(weekly) / 4)
    assert prof["name"] == "Justin Jefferson"
    assert prof["position"] == "WR"
    assert prof["team"] == "MIN"


async def test_carry_share_sums_before_dividing():
    """
    53 of MIN's 111 carries across weeks 10-13.

    A mean of the four weekly ratios would come out differently, and would let
    a 2-carry cameo in a 40-carry game weigh as much as a workhorse Sunday.
    """
    prof = (await nflverse.usage_profile(2026, 14))[MASON]
    assert prof["carry_share"] == pytest.approx(53 / 111)
    assert prof["carries_pg"] == pytest.approx(53 / 4)
    assert prof["targets_pg"] == pytest.approx((1 + 1 + 1 + 2) / 4)


async def test_carry_share_uses_the_players_own_team_denominator():
    """32 of CIN's 85 — not MIN's 111."""
    prof = (await nflverse.usage_profile(2026, 14))[CHASE_BROWN]
    assert prof["carry_share"] == pytest.approx(32 / 85)


async def test_window_counts_games_played_not_calendar_weeks():
    """
    Higgins has no stat line in weeks 12 or 13, so his window reaches back to
    week 9 instead of averaging two missed weeks in as zeros.
    """
    prof = (await nflverse.usage_profile(2026, 14))[HIGGINS]
    assert prof["weeks"] == [9, 10, 11]
    assert prof["games"] == 3
    assert prof["target_share"] == pytest.approx(
        (0.214285714285714 + 0.142857142857143 + 0.075) / 3)


async def test_snap_share_joins_through_the_crosswalk():
    """snap_counts carries no gsis id; the join is gsis -> pfr_id -> snaps."""
    prof = (await nflverse.usage_profile(2026, 14))[JEFFERSON]
    assert prof["pfr_id"] == "JeffJu00"
    assert prof["sleeper_id"] == "6794"
    assert prof["snap_share"] == pytest.approx((0.91 + 0.81 + 0.89 + 0.91) / 4)


async def test_lookback_is_honoured():
    prof = (await nflverse.usage_profile(2026, 14, lookback=2))[JEFFERSON]
    assert prof["weeks"] == [12, 13]
    assert prof["target_share"] == pytest.approx(
        (0.464285714285714 + 0.487179487179487) / 2)


async def test_window_excludes_the_target_week_itself():
    """Week 13's numbers must not leak into a profile built to project week 13."""
    prof = (await nflverse.usage_profile(2026, 13, lookback=4))[JEFFERSON]
    assert 13 not in prof["weeks"]
    assert prof["weeks"] == [9, 10, 11, 12]


async def test_no_prior_games_means_no_profile():
    assert await nflverse.usage_profile(2026, 9, lookback=4) == {}


# ── missing values ───────────────────────────────────────────────────────────

def test_na_is_none_not_zero():
    for raw in ("NA", "", "   ", "null", "NaN", "n/a", "not-a-number"):
        assert nflverse._num({"x": raw}, "x") is None
    assert nflverse._num({"x": "0"}, "x") == 0.0
    assert nflverse._num({"x": "-0.0476190476190476"}, "x") == pytest.approx(-0.0476190476190476)
    assert nflverse._num({}, "missing") is None
    assert nflverse._num(None, "x") is None


def test_mean_skips_missing_instead_of_counting_them_as_zero():
    rows = [{"target_share": "0.40"}, {"target_share": "NA"}, {"target_share": "0.20"}]
    assert nflverse._mean(rows, "target_share") == pytest.approx(0.30)
    assert nflverse._mean([{"target_share": "NA"}], "target_share") is None


async def test_rates_are_none_when_there_is_no_evidence(monkeypatch):
    """A player with NA everywhere gets None, never a confident 0.0."""
    async def fake_fetch(url):
        if "stats_player_week" in url:
            return [{"player_id": "X", "week": "12", "team": "MIN", "position": "WR",
                     "player_display_name": "Ghost", "target_share": "NA",
                     "air_yards_share": "NA", "wopr": "NA", "carries": "NA",
                     "targets": "NA", "receiving_epa": "NA"}]
        if "stats_team_week" in url:
            return [{"team": "MIN", "week": "12", "carries": "NA"}]
        return []

    monkeypatch.setattr(nflverse, "_fetch_csv", fake_fetch)
    nflverse.clear_cache()
    prof = (await nflverse.usage_profile(2026, 14))["X"]
    for key in ("target_share", "air_yards_share", "wopr", "carry_share",
                "snap_share", "targets_pg", "carries_pg", "rec_epa_pp"):
        assert prof[key] is None, key
    assert prof["games"] == 1


# ── Vegas ────────────────────────────────────────────────────────────────────

def test_positive_spread_line_means_the_home_team_is_favoured():
    """
    Pins the upstream sign convention against the moneylines, which say who was
    favoured regardless of who won — checking against the final score instead
    would just measure how often favourites cover.

    implied_totals() is built on this. If nfldata ever flips the sign, this
    fails here rather than silently inverting every game environment.
    """
    agree = disagree = 0
    for row in _read("games.csv"):
        spread = nflverse._num(row, "spread_line")
        away_ml = nflverse._num(row, "away_moneyline")
        home_ml = nflverse._num(row, "home_moneyline")
        if not spread or away_ml is None or home_ml is None or away_ml == home_ml:
            continue
        if (home_ml < away_ml) == (spread > 0):
            agree += 1
        else:
            disagree += 1
    assert agree >= 40 and disagree == 0, f"{agree} agree / {disagree} disagree"


async def test_implied_totals_split_the_total_by_the_spread():
    """Week 13 KC @ LA: total 43.5, spread +1.5, so LA 22.5 and KC 21.0."""
    got = await nflverse.implied_totals(2026, 13)
    assert got["LA"]["implied"] == pytest.approx(22.5)
    assert got["LA"]["home"] is True
    assert got["LA"]["opponent"] == "KC"
    assert got["KC"]["implied"] == pytest.approx(21.0)
    assert got["KC"]["home"] is False
    assert got["LA"]["implied"] + got["KC"]["implied"] == pytest.approx(43.5)
    assert got["LA"]["roof"] == "dome"


async def test_a_game_with_no_posted_line_yields_no_entry():
    """Week 16 is unpriced in the fixture — better absent than guessed."""
    assert await nflverse.implied_totals(2026, 16) == {}
    assert "PHI" not in await nflverse.implied_totals(2026, 16)
    assert await nflverse.implied_totals(2026, 14)      # week 14 is priced


# ── caching ──────────────────────────────────────────────────────────────────

async def test_a_success_is_fetched_once(offline):
    await nflverse.player_weeks(2026)
    await nflverse.player_weeks(2026)
    assert len([u for u in offline if "stats_player_week" in u]) == 1


async def test_seasons_do_not_share_a_cache_entry(offline):
    await nflverse.player_weeks(2026)
    await nflverse.player_weeks(2025)
    urls = [u for u in offline if "stats_player_week" in u]
    assert len(urls) == 2
    assert "2026" in urls[0] and "2025" in urls[1]


async def test_a_failure_expires_in_a_minute_not_six_hours(monkeypatch):
    async def empty(url):
        return []

    monkeypatch.setattr(nflverse, "_fetch_csv", empty)
    nflverse.clear_cache()
    assert await nflverse.player_weeks(2026) == {}

    marker = nflverse._cache[("player_weeks", 2026)][0]
    remaining = nflverse.SEASON_TTL - (time.time() - marker)
    assert remaining == pytest.approx(nflverse.FAIL_TTL, abs=2.0)


# ── totality ─────────────────────────────────────────────────────────────────

async def test_everything_is_empty_when_the_fetch_fails(monkeypatch):
    async def empty(url):
        return []

    monkeypatch.setattr(nflverse, "_fetch_csv", empty)
    nflverse.clear_cache()
    assert await nflverse.player_weeks(2026) == {}
    assert await nflverse.team_weeks(2026) == {}
    assert await nflverse.snap_counts(2026) == {}
    assert await nflverse.games(2026) == {}
    assert await nflverse.player_ids() == {}
    assert await nflverse.sleeper_index() == {}
    assert await nflverse.usage_profile(2026, 14) == {}
    assert await nflverse.implied_totals(2026, 14) == {}


async def test_malformed_rows_are_skipped_not_raised(monkeypatch):
    async def junk(url):
        return [{}, {"player_id": "", "week": "3"}, {"player_id": "A", "week": "NA"},
                {"team": "", "week": "3"}, {"home_team": "KC", "week": "x"},
                {"gsis_id": ""}, {"pfr_player_id": "", "week": "2"}]

    monkeypatch.setattr(nflverse, "_fetch_csv", junk)
    nflverse.clear_cache()
    assert await nflverse.player_weeks(2026) == {}
    assert await nflverse.team_weeks(2026) == {}
    assert await nflverse.snap_counts(2026) == {}
    assert await nflverse.games(2026) == {}
    assert await nflverse.player_ids() == {}


class _FakeClient:
    """Stands in for httpx.AsyncClient so the real _fetch_csv can be driven."""

    body = b""
    raises = None

    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def get(self, url):
        if type(self).raises:
            raise type(self).raises
        return _FakeResponse(type(self).body)


class _FakeResponse:
    def __init__(self, content):
        self.content = content

    def raise_for_status(self):
        return None


async def test_fetch_csv_swallows_transport_errors(monkeypatch):
    """A Sunday-morning nflverse blip must degrade to {}, never to a 500."""
    monkeypatch.setattr(_FakeClient, "raises", httpx.ConnectError("refused"))
    monkeypatch.setattr(nflverse.httpx, "AsyncClient", _FakeClient)
    assert await _REAL_FETCH("https://example.invalid/nope.csv") == []


async def test_fetch_csv_decompresses_gz_releases(monkeypatch):
    """Some nflverse releases are only published gzipped."""
    monkeypatch.setattr(_FakeClient, "raises", None)
    monkeypatch.setattr(_FakeClient, "body", gzip.compress(b"a,b\n1,2\n"))
    monkeypatch.setattr(nflverse.httpx, "AsyncClient", _FakeClient)
    assert await _REAL_FETCH("https://example.invalid/x.csv.gz") == [{"a": "1", "b": "2"}]


# ── crosswalk ────────────────────────────────────────────────────────────────

async def test_crosswalk_resolves_both_directions():
    ids = await nflverse.player_ids()
    assert ids[JEFFERSON]["sleeper_id"] == "6794"
    assert ids[JEFFERSON]["pfr_id"] == "JeffJu00"
    assert ids[JEFFERSON]["espn_id"] == "4262921"
    assert ids[JEFFERSON]["position"] == "WR"
    assert (await nflverse.sleeper_index())["6794"] == JEFFERSON
