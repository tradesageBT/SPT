import { useCallback, useEffect, useState } from 'react'

// Players you're chasing, per league, kept on this device only.
const key = (leagueId) => `spt_targets_${leagueId}`
const EVT = 'spt-targets-change'

function read(leagueId) {
  try {
    const v = JSON.parse(localStorage.getItem(key(leagueId)) || '{}')
    return v && typeof v === 'object' ? v : {}
  } catch { return {} }
}

export function useTargets(leagueId) {
  const [targets, setTargets] = useState(() => read(leagueId))

  useEffect(() => {
    setTargets(read(leagueId))
    const sync = () => setTargets(read(leagueId))
    window.addEventListener(EVT, sync)
    window.addEventListener('storage', sync)
    return () => { window.removeEventListener(EVT, sync); window.removeEventListener('storage', sync) }
  }, [leagueId])

  const toggle = useCallback((p) => {
    const next = { ...read(leagueId) }
    if (next[p.sleeper_id]) delete next[p.sleeper_id]
    else next[p.sleeper_id] = { name: p.name, position: p.position, owner: p.display_name || null, added: Date.now() }
    try { localStorage.setItem(key(leagueId), JSON.stringify(next)) } catch { /* storage blocked */ }
    setTargets(next)
    window.dispatchEvent(new Event(EVT))
  }, [leagueId])

  return [targets, toggle]
}
