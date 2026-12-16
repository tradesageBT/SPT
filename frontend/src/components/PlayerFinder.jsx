import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import { getMyRosterId } from '../utils/myTeam'

const POS_COLOR = { QB: '#e05c5c', RB: '#5cb8e0', WR: '#01d9ac', TE: '#e0a45c' }
const fmt = (n) => n?.toLocaleString() ?? '—'

// "Who has X, and what would it take?" answered from the league home page.
export default function PlayerFinder({ leagueId, teams }) {
  const [players, setPlayers] = useState(null)
  const [fetching, setFetching] = useState(false)
  const [q, setQ] = useState('')
  const inputRef = useRef(null)
  const myId = useMemo(() => getMyRosterId(leagueId, teams), [leagueId, teams])

  useEffect(() => {
    // Only load the player list once someone starts looking.
    if (!q.trim() || players !== null || fetching) return
    setFetching(true)
    api.getLeaguePlayers(leagueId)
      .then(setPlayers)
      .catch(() => setPlayers([]))
      .finally(() => setFetching(false))
  }, [q, players, fetching, leagueId])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement?.tagName || '')) {
        e.preventDefault()
        inputRef.current?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const results = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s || !players) return []
    return players
      .filter((p) => p.name?.toLowerCase().includes(s))
      .sort((a, b) => {
        const as = a.name.toLowerCase().startsWith(s) ? 0 : 1
        const bs = b.name.toLowerCase().startsWith(s) ? 0 : 1
        return as - bs || (b.fc_value || 0) - (a.fc_value || 0)
      })
      .slice(0, 6)
  }, [q, players])

  const teamById = useMemo(() => Object.fromEntries(teams.map((t) => [t.roster_id, t])), [teams])
  const loading = !!q.trim() && players === null

  return (
    <div className="pfind">
      <div className="pfind-input-wrap search-expand">
        <input
          ref={inputRef}
          className="pfind-input"
          type="search"
          placeholder="Find any player in this league…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') setQ('') }}
          aria-label="Find a player"
        />
        <kbd className="pfind-kbd">/</kbd>
      </div>
      {q.trim() && (
        <div className="pfind-results" role="list">
          {loading ? (
            <div className="pfind-empty">Loading players…</div>
          ) : results.length === 0 ? (
            <div className="pfind-empty">No rostered player matches “{q.trim()}”.</div>
          ) : results.map((p) => {
            const owner = teamById[p.roster_id]
            const mine = p.roster_id === myId
            return (
              <div key={p.sleeper_id} className={`pfind-row${mine ? ' is-mine' : ''}`} role="listitem">
                <span className="pfind-pos" style={{ background: POS_COLOR[p.position] || '#666' }}>{p.position}</span>
                <span className="pfind-who">
                  <span className="pfind-name">{p.name}</span>
                  <span className="pfind-meta">
                    {p.nfl_team}{p.age ? ` · ${p.age}y` : ''} · {mine ? 'Your team' : owner?.display_name ?? p.display_name}
                    {owner?.contention_category && !mine ? ` (${owner.contention_category})` : ''}
                  </span>
                </span>
                <span className="pfind-val">{fmt(p.fc_value)}</span>
                <span className="pfind-actions">
                  <Link className="pfind-btn" to={`/league/${leagueId}/team/${p.roster_id}`}>Team</Link>
                  <Link className="pfind-btn" to={`/league/${leagueId}/trades?player=${p.sleeper_id}`}>Ideas</Link>
                  {!mine && (
                    <Link className="pfind-btn pfind-btn-go" to={`/league/${leagueId}/evaluate?get=${p.sleeper_id}`}>Trade for</Link>
                  )}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
