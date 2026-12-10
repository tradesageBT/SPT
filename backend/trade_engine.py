"""
Smash / Pass / Trash categorization and trade idea generation.
"""
from collections import defaultdict

import slots
from bisect import bisect_left, bisect_right
from itertools import combinations

SMASH_VALUE = 4000
PASS_VALUE  = 1200
TRASH_VALUE = 400

FAIRNESS_PCT    = 0.15   # trades within 15% raw-value delta accepted
MIN_SIDE_VALUE  = 500    # filter out near-zero-value assets
SKILL_POS       = {"QB", "RB", "WR", "TE"}


# ---------------------------------------------------------------------------
# Smash / Pass / Trash categorization
# ---------------------------------------------------------------------------

def derive_thresholds(profiles: list[dict]) -> dict:
    """
    Smash/pass cutoffs taken from the league's own rostered values.

    The module constants are calibrated to the dynasty value scale. Rather than
    hardcoding a second set for redraft, derive them from the distribution so
    they hold whatever the scale is. Percentiles chosen to land near the
    dynasty constants on a dynasty league.
    """
    vals = sorted(
        p["fc_value"] for prof in profiles for p in prof.get("players", [])
        if p.get("fc_value", 0) > 0
    )
    if not vals:
        return {"smash": SMASH_VALUE, "pass": PASS_VALUE}
    at = lambda q: vals[min(len(vals) - 1, int(q * (len(vals) - 1)))]
    return {"smash": at(0.90), "pass": at(0.55)}


def categorize_players(profile: dict, thresholds: dict | None = None) -> dict:
    smash, passable, trash = [], [], []

    players = profile["players"]  # include taxi and IR
    # Defaults are the dynasty-calibrated constants, so dynasty is unchanged.
    smash_cut = (thresholds or {}).get("smash", SMASH_VALUE)
    pass_cut = (thresholds or {}).get("pass", PASS_VALUE)

    sorted_by_value = sorted(players, key=lambda x: x["fc_value"], reverse=True)
    top_two_ids = {p["sleeper_id"] for p in sorted_by_value[:2]}

    for p in players:
        v = p["fc_value"]
        is_top = p["sleeper_id"] in top_two_ids
        entry = {**p, "is_top": is_top}

        if is_top or v >= smash_cut:
            smash.append(entry)
        elif v >= pass_cut:
            passable.append(entry)
        else:
            trash.append(entry)

    return {
        "smash": sorted(smash, key=lambda x: x["fc_value"], reverse=True),
        "pass":  sorted(passable, key=lambda x: x["fc_value"], reverse=True),
        "trash": sorted(trash, key=lambda x: x["fc_value"], reverse=True),
    }


# ---------------------------------------------------------------------------
# Lineup delta — the core new metric
# ---------------------------------------------------------------------------

def _build_roster_state(team_profile: dict):
    """Return (starters, bench, pos_counts) dicts for simulation."""
    starters: dict[str, list[int]] = defaultdict(list)
    bench:    dict[str, list[int]] = defaultdict(list)

    for p in team_profile.get("players", []):
        if p.get("on_taxi") or p.get("on_ir"):
            continue
        pos = p.get("position", "")
        if pos not in SKILL_POS:
            continue
        val = p.get("fc_value", 0)
        if p.get("is_starter"):
            starters[pos].append(val)
        else:
            bench[pos].append(val)

    for pos in starters:
        starters[pos].sort(reverse=True)
    for pos in bench:
        bench[pos].sort(reverse=True)

    pos_counts = {pos: len(vals) for pos, vals in starters.items()}
    return starters, bench, pos_counts


# Trade generation calls compute_trade_breakdown hundreds of thousands of times
# against the same dozen rosters, and rebuilding each roster's state from its
# full player list was ~60% of the runtime. Keyed by object identity; the stored
# profile reference makes a recycled id() impossible to mistake for a hit.
_ROSTER_STATE_CACHE: dict[int, tuple] = {}
_ROSTER_STATE_CACHE_MAX = 256


def _cached_roster_state(team_profile: dict):
    hit = _ROSTER_STATE_CACHE.get(id(team_profile))
    if hit is not None and hit[0] is team_profile:
        return hit[1]
    starters, bench, pos_slots = _build_roster_state(team_profile)
    starter_set = {p["sleeper_id"] for p in team_profile.get("players", []) if p.get("is_starter")}
    state = (starters, bench, pos_slots, starter_set, _slot_roster_state(team_profile))
    if len(_ROSTER_STATE_CACHE) >= _ROSTER_STATE_CACHE_MAX:
        _ROSTER_STATE_CACHE.clear()
    _ROSTER_STATE_CACHE[id(team_profile)] = (team_profile, state)
    return state


# ---------------------------------------------------------------------------
# Lineup model from the league's real slots
# ---------------------------------------------------------------------------
#
# The original breakdown treated "starters" as whoever the manager has set in
# Sleeper right now, one bucket per position. That ignores FLEX and SUPER_FLEX
# (a received RB could never take a FLEX spot from a WR), counts a benched stud
# as bench, and in the offseason, when Sleeper's starters are empty, makes
# every lineup delta zero. When the profile carries the league's
# roster_positions, the lineup is instead the best legal one by value.

def _skill_tokens(roster_positions) -> list[str] | None:
    tokens = [
        t for t in slots.lineup_slots(roster_positions)
        if slots.is_projected(t) and (slots.eligible_positions(t) & SKILL_POS)
    ]
    return tokens or None


def _slot_capacity(tokens: list[str]) -> dict:
    """
    Split the slots into dedicated counts per position and the flex slots'
    eligible position sets. Precomputed once per league shape.
    """
    dedicated: dict[str, int] = defaultdict(int)
    flex: list[frozenset] = []
    for t in tokens:
        elig = frozenset(slots.eligible_positions(t) & SKILL_POS)
        if len(elig) == 1:
            dedicated[next(iter(elig))] += 1
        elif elig:
            flex.append(elig)
    flex_reach = {pos: sum(1 for f in flex if pos in f) for pos in SKILL_POS}
    return {"dedicated": dict(dedicated), "flex": flex, "flex_reach": flex_reach}


def _position_part(items: list[tuple[str, str, int]], pos: str, capacity: dict):
    """
    One position's share of a lineup: (dedicated total, dedicated ids, flex
    leftovers). `items` must be sorted by (-value, id).
    """
    n = capacity["dedicated"].get(pos, 0)
    ded = items[:n]
    return (sum(v for _, _, v in ded), {sid for sid, _, _ in ded},
            items[n:n + capacity["flex_reach"].get(pos, 0)])


def _fill_flex(leftovers: list[tuple[str, str, int]], flex: list[frozenset]):
    """Best assignment of leftovers to flex slots: (total, seated ids)."""
    if not flex or not leftovers:
        return 0, set()
    if len(flex) == 1:
        elig = flex[0]
        best = None
        for item in leftovers:
            if item[1] in elig and (best is None or (-item[2], item[0]) < (-best[2], best[0])):
                best = item
        return (best[2], {best[0]}) if best else (0, set())
    # Greedy by value with augmenting paths: optimal on this (transversal
    # matroid) structure, and the sets here are a handful of items.
    leftovers = sorted(leftovers, key=lambda x: (-x[2], x[0]))
    owner: dict[int, int] = {}

    def _seat(i: int, seen: set) -> bool:
        pos = leftovers[i][1]
        for si, elig in enumerate(flex):
            if si in seen or pos not in elig:
                continue
            seen.add(si)
            if si not in owner or _seat(owner[si], seen):
                owner[si] = i
                return True
        return False

    for i in range(len(leftovers)):
        if len(owner) == len(flex):
            break
        _seat(i, set())
    return sum(leftovers[i][2] for i in owner.values()), {leftovers[i][0] for i in owner.values()}


def _sorted_by_pos(pool) -> dict[str, list[tuple[str, str, int]]]:
    by_pos: dict[str, list[tuple[str, str, int]]] = defaultdict(list)
    for item in pool:
        by_pos[item[1]].append(item)
    for items in by_pos.values():
        items.sort(key=lambda x: (-x[2], x[0]))
    return by_pos


def _best_lineup(pool: list[tuple[str, str, int]], tokens: list[str], capacity: dict):
    """
    (total value, started ids) of the best legal lineup from (id, pos, value).

    Exact, and much cheaper than a general matching because eligibility here is
    by position alone: each dedicated slot takes the best remaining player of
    its position (swapping a better same-position player in never hurts), and
    only the few flex slots need a real matching, over at most `flex_reach`
    leftovers per position. Checked against brute force in the tests.
    """
    total, started, leftovers = 0, set(), []
    for pos, items in _sorted_by_pos(pool).items():
        t, ids, left = _position_part(items, pos, capacity)
        total += t
        started |= ids
        leftovers.extend(left)
    ft, fids = _fill_flex(leftovers, capacity["flex"])
    return total + ft, started | fids


def _slot_roster_state(team_profile: dict):
    tokens = _skill_tokens(team_profile.get("roster_positions"))
    if not tokens:
        return None
    capacity = _slot_capacity(tokens)
    pool = [
        (p["sleeper_id"], p.get("position", ""), p.get("fc_value", 0) or 0)
        for p in team_profile.get("players", [])
        if p.get("position") in SKILL_POS and not p.get("on_taxi") and not p.get("on_ir")
    ]
    by_pos = _sorted_by_pos(pool)
    parts = {pos: _position_part(items, pos, capacity) for pos, items in by_pos.items()}
    total, started = _best_lineup(pool, tokens, capacity)
    return {"capacity": capacity, "by_pos": by_pos, "parts": parts, "total": total, "started": started}


def _slot_breakdown(state, gives: list[dict], receives: list[dict]) -> dict:
    capacity, by_pos, parts = state["capacity"], state["by_pos"], state["parts"]
    before, started_before = state["total"], state["started"]

    gives = [p for p in gives if p.get("position") in SKILL_POS]
    give_ids = {p.get("sleeper_id") for p in gives}
    starters_lost = sum(p.get("fc_value", 0) for p in gives if p.get("sleeper_id") in started_before)
    bench_lost = sum(p.get("fc_value", 0) for p in gives if p.get("sleeper_id") not in started_before)

    incoming = [
        (f"in:{p.get('sleeper_id')}", p.get("position", ""), p.get("fc_value", 0) or 0)
        for p in receives if p.get("position") in SKILL_POS
    ]

    # Only the positions the trade touches change; reuse the rest. Started ids
    # are only needed for the incoming players, so they're collected for those.
    touched = {p.get("position") for p in gives}
    for x in incoming:
        touched.add(x[1])
    after, leftovers, seated_in = 0, [], set()
    for pos, part in parts.items():
        if pos in touched:
            continue
        after += part[0]
        leftovers.extend(part[2])
    for pos in touched:
        items = [x for x in by_pos.get(pos, ()) if x[0] not in give_ids]
        mine = [x for x in incoming if x[1] == pos]
        if mine:
            items.extend(mine)
            items.sort(key=lambda x: (-x[2], x[0]))
        t, ids, left = _position_part(items, pos, capacity)
        after += t
        seated_in |= ids
        leftovers.extend(left)
    ft, fids = _fill_flex(leftovers, capacity["flex"])
    after += ft
    started_after = seated_in | fids

    starters_gained = sum(v for sid, _, v in incoming if sid in started_after)
    bench_gained = sum(v for sid, _, v in incoming if sid not in started_after)
    return {
        "starters_lost":   starters_lost,
        "bench_lost":      bench_lost,
        "starters_gained": starters_gained,
        "bench_gained":    bench_gained,
        "lineup_delta":    after - before,
    }


def compute_trade_breakdown(
    team_profile: dict,
    gives: list[dict],
    receives: list[dict],
) -> dict:
    """
    Detailed breakdown of a trade's impact on this team's roster.

    Returns:
      starters_lost   – value of given players who were starters
      bench_lost      – value of given players who were bench
      starters_gained – value of received players who would start
      bench_gained    – value of received players who would bench
      lineup_delta    – net change in starting lineup value after simulation
                        (accounts for bench fill-ins when starters leave)
    """
    base_starters, base_bench, pos_slots, starter_set, slot_state = _cached_roster_state(team_profile)
    if slot_state is not None:
        return _slot_breakdown(slot_state, gives, receives)

    # Legacy path for profiles without roster_positions: Sleeper's current
    # starters, one bucket per position.
    # Copies: the simulation below mutates these lists.
    starters: dict[str, list[int]] = defaultdict(list, {k: list(v) for k, v in base_starters.items()})
    bench:    dict[str, list[int]] = defaultdict(list, {k: list(v) for k, v in base_bench.items()})

    # Categorise given players before touching the roster
    starters_lost = 0
    bench_lost    = 0

    for p in gives:
        if p.get("position") not in SKILL_POS:
            continue
        if p.get("sleeper_id") in starter_set:
            starters_lost += p.get("fc_value", 0)
        else:
            bench_lost += p.get("fc_value", 0)

    before = sum(sum(v) for v in starters.values())

    # --- Simulate removes ---
    for p in gives:
        pos = p.get("position", "")
        val = p.get("fc_value", 0)
        if pos not in SKILL_POS:
            continue
        if val in starters.get(pos, []):
            starters[pos].remove(val)
            if bench.get(pos):
                promoted = bench[pos].pop(0)
                starters[pos].append(promoted)
                starters[pos].sort(reverse=True)
        elif val in bench.get(pos, []):
            bench[pos].remove(val)

    # --- Simulate adds, tracking who starts vs benches ---
    starters_gained = 0
    bench_gained    = 0

    for p in receives:
        pos = p.get("position", "")
        val = p.get("fc_value", 0)
        if pos not in SKILL_POS:
            continue

        n_slots   = pos_slots.get(pos, 0)
        n_current = len(starters.get(pos, []))

        if n_current < n_slots:
            starters[pos].append(val)
            starters[pos].sort(reverse=True)
            starters_gained += val
        elif starters.get(pos) and val > min(starters[pos]):
            worst = min(starters[pos])
            starters[pos].remove(worst)
            starters[pos].append(val)
            starters[pos].sort(reverse=True)
            bench[pos].append(worst)
            bench[pos].sort(reverse=True)
            starters_gained += val        # this player will start
        else:
            bench[pos].append(val)
            bench_gained += val

    after = sum(sum(v) for v in starters.values())

    return {
        "starters_lost":   starters_lost,
        "bench_lost":      bench_lost,
        "starters_gained": starters_gained,
        "bench_gained":    bench_gained,
        "lineup_delta":    after - before,
    }


def compute_lineup_delta(team_profile: dict, gives: list[dict], receives: list[dict]) -> int:
    return compute_trade_breakdown(team_profile, gives, receives)["lineup_delta"]


# ---------------------------------------------------------------------------
# Trade generation helpers
# ---------------------------------------------------------------------------

def _value(items: list[dict]) -> int:
    return sum(x.get("fc_value", 0) for x in items)


# Consolidation premium. One elite asset is worth more than the same total
# spread over several: it takes one roster spot and one lineup slot. Every
# asset after a package's most valuable one counts at _PACKAGE_DISCOUNT, so two
# 3,000 players no longer "match" a 6,000 player.
_PACKAGE_DISCOUNT = 0.85

# Extra discount for each additional player of the same position on one side,
# on top of the package discount: four WR3s can't add up to a WR1.
_STACK_DISCOUNT = 0.80


def _effective_value(items: list[dict]) -> int:
    """
    Trade value with a consolidation discount.

    Sorted by value, the first asset counts in full and each later one at
    _PACKAGE_DISCOUNT; players repeating a position on the same side are also
    discounted by _STACK_DISCOUNT per repeat. Picks take the package discount
    but not the positional one.
    """
    pos_seen: dict[str, int] = {}
    total = 0.0
    for i, item in enumerate(sorted(items, key=lambda x: x.get("fc_value", 0), reverse=True)):
        val = item.get("fc_value", 0)
        factor = 1.0 if i == 0 else _PACKAGE_DISCOUNT
        pos = item.get("position", "")
        if pos in SKILL_POS:
            n = pos_seen.get(pos, 0)
            factor *= _STACK_DISCOUNT ** n
            pos_seen[pos] = n + 1
        total += val * factor
    return int(total)


def _is_fair(v_a: int, v_b: int, pct: float = FAIRNESS_PCT) -> bool:
    if v_a == 0 and v_b == 0:
        return True
    return abs(v_a - v_b) / max(v_a, v_b, 1) <= pct


# ---------------------------------------------------------------------------
# Core trade generator
# ---------------------------------------------------------------------------

def generate_trades_between(
    team_a: dict,
    team_b: dict,
    cat_a: dict,
    cat_b: dict,
    include_smash: bool = False,
    include_picks: bool = False,
    force_mode: bool = False,
    expand_mode: bool = False,
    force_player_id: str | None = None,
) -> list[dict]:
    trades = []

    tradeable_a = list(cat_a["pass"])
    tradeable_b = list(cat_b["pass"])

    effective_force = force_mode or expand_mode

    # In force/expand mode always include smash on both sides — needed to match high-value players
    if include_smash or effective_force:
        tradeable_a += cat_a.get("smash", [])
        tradeable_b += cat_b.get("smash", [])

    picks_a = [_pick_asset(p) for p in sorted(team_a.get("picks", []), key=lambda x: x["fc_value"], reverse=True)[:4]]
    picks_b = [_pick_asset(p) for p in sorted(team_b.get("picks", []), key=lambda x: x["fc_value"], reverse=True)[:4]]

    if include_picks or effective_force:
        tradeable_a += picks_a
        tradeable_b += picks_b

    # 15% normal, 20% force, 50% expand
    if expand_mode:
        fairness_pct = FAIRNESS_PCT * (10/3)
    elif force_mode:
        fairness_pct = FAIRNESS_PCT * (4/3)
    else:
        fairness_pct = FAIRNESS_PCT

    min_side = 0 if force_mode or expand_mode else MIN_SIDE_VALUE

    def _build_trade(gives_a, gives_b, reason):
        val_a = _value(gives_a)
        val_b = _value(gives_b)
        if val_a < min_side or val_b < min_side:
            return None
        # Use effective (stacking-discounted) value for fairness gating so that
        # multiple same-position players can't stack up to an elite single player.
        eff_a = _effective_value(gives_a)
        eff_b = _effective_value(gives_b)
        if not _is_fair(eff_a, eff_b, fairness_pct):
            return None

        breakdown_a = compute_trade_breakdown(team_a, gives_a, gives_b)
        breakdown_b = compute_trade_breakdown(team_b, gives_b, gives_a)

        return {
            "team_a": {"roster_id": team_a["roster_id"], "display_name": team_a["display_name"], "contention_category": team_a.get("contention_category")},
            "team_b": {"roster_id": team_b["roster_id"], "display_name": team_b["display_name"], "contention_category": team_b.get("contention_category")},
            "a_gives": gives_a,
            "b_gives": gives_b,
            "value_a_gives": val_a,
            "value_b_gives": val_b,
            "effective_value_a_gives": eff_a,
            "effective_value_b_gives": eff_b,
            "value_delta": abs(val_a - val_b),
            "lineup_delta_a": breakdown_a["lineup_delta"],
            "lineup_delta_b": breakdown_b["lineup_delta"],
            "breakdown_a": breakdown_a,
            "breakdown_b": breakdown_b,
            "reason": reason,
        }

    # Packages are enumerated against value-sorted indexes: for each package on
    # one side, bisect finds the slice of the other side within the fairness
    # band instead of testing every combination. Matches are visited in their
    # original order so the output (and its tie-breaking) is unchanged.
    #
    # With a forced player only packages containing them are built; the caller
    # throws every other trade away, and skipping them is most of the saving.
    def _singles(pool):
        if force_player_id is None:
            return [[x] for x in pool]
        return [[x] for x in pool if x.get("sleeper_id") == force_player_id]

    def _pairs(pool):
        pairs = [list(c) for c in combinations(pool, 2)]
        if force_player_id is None:
            return pairs
        return [c for c in pairs if any(x.get("sleeper_id") == force_player_id for x in c)]

    forced_on_a = force_player_id is not None and any(x.get("sleeper_id") == force_player_id for x in tradeable_a)
    forced_on_b = force_player_id is not None and any(x.get("sleeper_id") == force_player_id for x in tradeable_b)
    if force_player_id is not None and not (forced_on_a or forced_on_b):
        sing_a = pair_a = sing_b = pair_b = []
    else:
        all_sing_a = [[x] for x in tradeable_a]
        all_sing_b = [[x] for x in tradeable_b]
        all_pair_a = [list(c) for c in combinations(tradeable_a, 2)]
        all_pair_b = [list(c) for c in combinations(tradeable_b, 2)]
        # The forced player's side is restricted; the other side stays full.
        sing_a = _singles(tradeable_a) if forced_on_a else all_sing_a
        pair_a = _pairs(tradeable_a) if forced_on_a else all_pair_a
        sing_b = _singles(tradeable_b) if forced_on_b else all_sing_b
        pair_b = _pairs(tradeable_b) if forced_on_b else all_pair_b

    def _index(packages, value_of):
        vals = [value_of(pk) for pk in packages]
        order = sorted(range(len(packages)), key=lambda i: vals[i])
        return [vals[i] for i in order], order

    def _matches(v, index):
        """Original positions of packages whose value is fair against v."""
        sorted_vals, order = index
        # |v - w| / max(v, w) <= pct  <=>  v*(1-pct) <= w <= v/(1-pct)
        lo = v * (1 - fairness_pct)
        hi = v / (1 - fairness_pct) if fairness_pct < 1 else float("inf")
        i = bisect_left(sorted_vals, lo - 1e-9)
        j = bisect_right(sorted_vals, hi + 1e-9)
        return sorted(order[i:j])

    def _gen(left, right, value_left, value_right, reason_fn):
        index = _index(right, value_right)
        for gl in left:
            vl = value_left(gl)
            for k in _matches(vl, index):
                gr = right[k]
                if not _is_fair(vl, value_right(gr), fairness_pct):
                    continue  # guard the float edges of the bisect window
                t = _build_trade(gl, gr, reason_fn(gl, gr))
                if t:
                    trades.append(t)

    raw = lambda pk: pk[0]["fc_value"]
    eff = _effective_value

    # --- 1-for-1 ---
    _gen(sing_a, sing_b, raw, raw,
         lambda ga, gb: f"1-for-1: {team_a['display_name']} {ga[0].get('position', '')} ↔ {team_b['display_name']} {gb[0].get('position', '')}")

    # --- 2-for-1 ---
    _gen(pair_a, sing_b, eff, raw,
         lambda ga, gb: f"2-for-1: {team_a['display_name']} consolidates depth")

    # B's pairs for one of A's singles. Iterated pair-major in the original, so
    # keep that order: for each B pair, the fair A singles.
    index_a1 = _index(sing_a, raw)
    for gb in pair_b:
        vb = eff(gb)
        for k in _matches(vb, index_a1):
            ga = sing_a[k]
            if not _is_fair(raw(ga), vb, fairness_pct):
                continue
            t = _build_trade(ga, gb, f"2-for-1: {team_b['display_name']} consolidates depth")
            if t:
                trades.append(t)

    # --- 2-for-2 ---
    _gen(pair_a, pair_b, eff, eff,
         lambda ga, gb: f"2-for-2: {team_a['display_name']} ↔ {team_b['display_name']}")

    # --- Pick for player (rebuilder ↔ win-now; skip when picks already in pool) ---
    if not include_picks and not effective_force:
        a_rebuild = (team_a.get("contention_score") or 0.5) < 0.4
        b_rebuild = (team_b.get("contention_score") or 0.5) < 0.4

        if a_rebuild and not b_rebuild:
            for pick in sorted(team_a.get("picks", []), key=lambda x: x["fc_value"], reverse=True)[:3]:
                for pb in tradeable_b:
                    if _is_fair(pick["fc_value"], pb["fc_value"]):
                        pk = _pick_asset(pick)
                        t = _build_trade([pk], [pb], f"Rebuild: {team_a['display_name']} pick → player")
                        if t:
                            trades.append(t)

        if b_rebuild and not a_rebuild:
            for pick in sorted(team_b.get("picks", []), key=lambda x: x["fc_value"], reverse=True)[:3]:
                for pa in tradeable_a:
                    if _is_fair(pa["fc_value"], pick["fc_value"]):
                        pk = _pick_asset(pick)
                        t = _build_trade([pa], [pk], f"Rebuild: {team_b['display_name']} pick → player")
                        if t:
                            trades.append(t)

    # --- Dedupe ---
    seen = set()
    unique = []
    for t in trades:
        key = tuple(sorted(x["sleeper_id"] for x in t["a_gives"] + t["b_gives"]))
        if key not in seen:
            seen.add(key)
            unique.append(t)

    # Sort: both-sides-upgrade first, then by combined lineup improvement, then value fairness
    def _sort_key(t):
        ld_a = t["lineup_delta_a"]
        ld_b = t["lineup_delta_b"]
        both_up   = -(ld_a > 0 and ld_b > 0)
        one_up    = -(ld_a > 0 or  ld_b > 0)
        combined  = -(ld_a + ld_b)
        return (both_up, one_up, combined, t["value_delta"])

    sorted_trades = sorted(unique, key=_sort_key)
    if force_player_id:
        # Prioritise trades containing the forced player, then fill with others up to cap
        with_player = [t for t in sorted_trades if _has_player(t, force_player_id)]
        without    = [t for t in sorted_trades if not _has_player(t, force_player_id)]
        cap = 60 if expand_mode else 30
        return (with_player + without)[:cap]
    if expand_mode:
        return sorted_trades[:60]
    return sorted_trades[:20]


def _has_player(trade: dict, sleeper_id: str) -> bool:
    return any(p.get("sleeper_id") == sleeper_id for p in trade["a_gives"] + trade["b_gives"])


def _pick_asset(pick: dict) -> dict:
    return {
        "sleeper_id": f"pick_{pick['season']}_{pick['round']}",
        "name": f"{pick['season']} Rd {pick['round']}",
        "position": "PK",
        "fc_value": pick["fc_value"],
    }


def generate_all_trades(
    profiles: list[dict],
    include_smash: bool = False,
    include_picks: bool = False,
    force_mode: bool = False,
    expand_mode: bool = False,
    thresholds: dict | None = None,
) -> list[dict]:
    cats = {p["roster_id"]: categorize_players(p, thresholds) for p in profiles}
    all_trades = []
    for a, b in combinations(profiles, 2):
        all_trades.extend(
            generate_trades_between(
                a, b, cats[a["roster_id"]], cats[b["roster_id"]],
                include_smash=include_smash,
                include_picks=include_picks,
                force_mode=force_mode,
                expand_mode=expand_mode,
            )
        )
    return all_trades
