"""Slice tiny, real fixtures out of the full nflverse files."""
import csv, sys, os
csv.field_size_limit(10_000_000)

RAW, OUT = sys.argv[1], sys.argv[2]
TEAMS = {"MIN", "DAL", "CIN"}
WK_LO, WK_HI = 9, 13
os.makedirs(OUT, exist_ok=True)


def slice_csv(src, dst, keep):
    with open(os.path.join(RAW, src), newline='', encoding='utf-8') as f:
        r = csv.DictReader(f)
        rows = [row for row in r if keep(row)]
        fields = r.fieldnames
    with open(os.path.join(OUT, dst), "w", newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)
    print(f"{dst}: {len(rows)} rows, {len(fields)} cols")
    return rows


def wk(row):
    try:
        return int(row["week"])
    except Exception:
        return -1


players = slice_csv(
    "stats_player_week_2026.csv", "stats_player_week.csv",
    lambda r: r["team"] in TEAMS and WK_LO <= wk(r) <= WK_HI)

slice_csv(
    "stats_team_week_2026.csv", "stats_team_week.csv",
    lambda r: r["team"] in TEAMS and WK_LO <= wk(r) <= WK_HI)

slice_csv(
    "snap_counts_2026.csv", "snap_counts.csv",
    lambda r: r["team"] in TEAMS and WK_LO <= wk(r) <= WK_HI)

slice_csv(
    "games.csv", "games.csv",
    lambda r: r.get("season") == "2026" and 13 <= wk(r) <= 16)

gsis = {r["player_id"] for r in players if r.get("player_id")}
slice_csv("db_playerids.csv", "player_ids.csv", lambda r: r.get("gsis_id") in gsis)
