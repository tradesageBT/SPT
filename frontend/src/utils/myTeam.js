import { getSleeperUser } from './sleeperUser'

// Which roster in this league is "yours". A saved pick wins; otherwise the
// Sleeper username from My Leagues matches an owner_id. Null when unknown.
const key = (leagueId) => `spt_my_team_${leagueId}`

export function getMyRosterId(leagueId, teams = []) {
  try {
    const saved = localStorage.getItem(key(leagueId))
    if (saved && teams.some((t) => String(t.roster_id) === saved)) return Number(saved)
  } catch { /* storage blocked */ }
  const me = getSleeperUser()
  const mine = me && teams.find((t) => t.owner_id === me.user_id)
  return mine ? mine.roster_id : null
}

export function saveMyRosterId(leagueId, rosterId) {
  try {
    if (rosterId == null) localStorage.removeItem(key(leagueId))
    else localStorage.setItem(key(leagueId), String(rosterId))
  } catch { /* storage blocked */ }
}
