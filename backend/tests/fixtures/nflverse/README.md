# nflverse fixtures

Real rows, sliced out of the live nflverse releases so `test_nflverse.py` can
run with no network. Headers are untouched — these are the actual upstream
column sets (150 columns in `stats_player_week.csv`), because a hand-trimmed
header would stop the tests from catching an upstream rename.

| file | slice |
|---|---|
| `stats_player_week.csv` | 2026, weeks 9–13, teams MIN / DAL / CIN |
| `stats_team_week.csv` | same |
| `snap_counts.csv` | same |
| `games.csv` | 2026, weeks 13–16 (week 16 has no lines posted yet — that is deliberate, it is the "no line" test case) |
| `player_ids.csv` | the dynastyprocess crosswalk, filtered to the gsis ids above |

Those three teams were chosen because they give a clean spread of usage: a
dominant WR1 on a full sample (Justin Jefferson, 5 of 5 weeks), a committee
backfield, and a receiver who missed the back half of the window (Tee Higgins,
weeks 9–11 only) — which is what the "games played, not calendar weeks"
behaviour is tested against.

Regenerated with:

```
RAW=<scratch dir with the five full files downloaded>
python -I slice_fixtures.py "$RAW" backend/tests/fixtures/nflverse
```

Sources (CC BY 4.0): `nflverse/nflverse-data` releases `stats_player`,
`stats_team`, `snap_counts`; `nflverse/nfldata` `data/games.csv`;
`dynastyprocess/data` `files/db_playerids.csv`.
