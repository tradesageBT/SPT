// Remembers team and player values per league on this device so the league
// page can say what moved since you last looked. The baseline only rolls
// forward after a gap, so a few refreshes in one sitting don't erase it.
const key = (leagueId) => `spt_snapshot_${leagueId}`
const GAP_MS = 6 * 60 * 60 * 1000

function valuesOf(teams) {
  const t = {}, p = {}
  for (const team of teams) {
    t[team.roster_id] = team.total_value || 0
    for (const pl of team.roster_data?.players || team.players || []) {
      if (pl.sleeper_id && pl.fc_value) p[pl.sleeper_id] = [pl.fc_value, team.roster_id]
    }
  }
  return { t, p }
}

export function compareToLastVisit(leagueId, teams, now = Date.now()) {
  let saved = null
  try { saved = JSON.parse(localStorage.getItem(key(leagueId)) || 'null') } catch { /* ignore */ }
  const current = { at: now, ...valuesOf(teams) }
  let baseline = saved?.baseline || null
  if (saved?.latest && now - saved.latest.at > GAP_MS) baseline = saved.latest
  try { localStorage.setItem(key(leagueId), JSON.stringify({ baseline, latest: current })) } catch { /* storage full or blocked */ }
  if (!baseline) return null

  const teamDelta = {}
  for (const [rid, v] of Object.entries(current.t)) {
    if (baseline.t[rid] != null) teamDelta[rid] = v - baseline.t[rid]
  }
  const names = {}
  for (const team of teams) for (const pl of team.roster_data?.players || team.players || []) names[pl.sleeper_id] = pl
  const moves = []
  for (const [sid, [v, rid]] of Object.entries(current.p)) {
    const before = baseline.p[sid]
    if (!before) continue
    const d = v - before[0]
    const pct = before[0] ? d / before[0] : 0
    if (Math.abs(d) >= 150 && Math.abs(pct) >= 0.04) moves.push({ player: names[sid], delta: d, pct, rosterId: rid, movedTeams: before[1] !== rid ? before[1] : null })
  }
  moves.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
  const changedHands = moves.filter((m) => m.movedTeams)
  return { since: baseline.at, teamDelta, risers: moves.filter((m) => m.delta > 0).slice(0, 3), fallers: moves.filter((m) => m.delta < 0).slice(0, 3), changedHands }
}
