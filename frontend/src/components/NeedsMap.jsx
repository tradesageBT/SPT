import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { getMyRosterId, saveMyRosterId } from '../utils/myTeam'

const POS = ['QB', 'RB', 'WR', 'TE']

// rank 1 (best) → teal, middle → neutral, n (worst) → red
function cellStyle(rank, n) {
  if (!rank || !n) return undefined
  const t = (rank - 1) / Math.max(1, n - 1) // 0 best … 1 worst
  if (t <= 0.5) {
    const a = (0.5 - t) * 2 // 1 at best
    return { background: `rgba(1,217,172,${0.08 + a * 0.42})`, color: a > 0.55 ? '#06251e' : undefined }
  }
  const a = (t - 0.5) * 2 // 1 at worst
  return { background: `rgba(224,92,92,${0.08 + a * 0.47})`, color: a > 0.6 ? '#2a0b0b' : undefined }
}

function tier(rank, n) {
  const third = Math.ceil(n / 3)
  return rank <= third ? 'strong' : rank > n - third ? 'weak' : 'mid'
}

// Teams that are strong where you're weak and weak where you're strong.
function partnersFor(me, teams, n) {
  if (!me) return []
  const myWeak = POS.filter((p) => tier(me.positional_rank?.[p], n) === 'weak')
  const myStrong = POS.filter((p) => tier(me.positional_rank?.[p], n) === 'strong')
  return teams
    .filter((t) => t.roster_id !== me.roster_id)
    .map((t) => {
      const theyHave = myWeak.filter((p) => tier(t.positional_rank?.[p], n) === 'strong')
      const theyNeed = myStrong.filter((p) => tier(t.positional_rank?.[p], n) === 'weak')
      return { team: t, theyHave, theyNeed, score: theyHave.length * 2 + theyNeed.length * 2 + (theyHave.length && theyNeed.length ? 1 : 0) }
    })
    .filter((x) => x.theyHave.length && x.theyNeed.length)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
}

export default function NeedsMap({ teams, leagueId }) {
  const n = teams[0]?.positional_rank?.n || teams.length
  const [myId, setMyId] = useState(() => getMyRosterId(leagueId, teams))
  const [sortPos, setSortPos] = useState(null)

  const me = teams.find((t) => t.roster_id === myId) || null
  const partners = useMemo(() => partnersFor(me, teams, n), [me, teams, n])

  const rows = useMemo(() => {
    if (!sortPos) return teams
    // Sorting by a position puts the teams that need it most on top.
    return [...teams].sort((a, b) => (b.positional_rank?.[sortPos] || 0) - (a.positional_rank?.[sortPos] || 0))
  }, [teams, sortPos])

  function pickMe(id) {
    const v = id ? Number(id) : null
    setMyId(v)
    saveMyRosterId(leagueId, v)
  }

  return (
    <div className="needs-map">
      <div className="needs-map-head">
        <div>
          <h2 className="section-title" style={{ margin: 0 }}>Who needs what</h2>
          <p className="needs-map-sub">League rank at each position. Tap a position to see who needs it most.</p>
        </div>
        <label className="needs-me">
          <span>Your team</span>
          <select value={myId ?? ''} onChange={(e) => pickMe(e.target.value)}>
            <option value="">Choose…</option>
            {teams.map((t) => <option key={t.roster_id} value={t.roster_id}>{t.display_name}</option>)}
          </select>
        </label>
      </div>

      {me && (
        <div className="needs-partners">
          <div className="needs-partners-title">Best trade partners for {me.display_name}</div>
          {partners.length === 0 ? (
            <div className="needs-partner-empty">No team lines up cleanly right now. Your strengths and needs match the league's.</div>
          ) : partners.map(({ team, theyHave, theyNeed }) => (
            <Link key={team.roster_id} className="needs-partner" to={`/league/${leagueId}/trades?roster_id=${me.roster_id}`}>
              <span className="needs-partner-name">{team.display_name}</span>
              <span className="needs-partner-why">
                Has the <b>{theyHave.join('/')}</b> you need, needs your <b>{theyNeed.join('/')}</b>
              </span>
              <span className="needs-partner-go">Trades →</span>
            </Link>
          ))}
        </div>
      )}

      <div className="needs-grid" role="table" aria-label="Positional rank by team">
        <div className="needs-row needs-row-head" role="row">
          <span className="needs-team-cell" role="columnheader">Team</span>
          {POS.map((p) => (
            <button
              key={p}
              type="button"
              role="columnheader"
              className={`needs-pos-head${sortPos === p ? ' on' : ''}`}
              onClick={() => setSortPos(sortPos === p ? null : p)}
              aria-pressed={sortPos === p}
            >
              {p}{sortPos === p ? ' ↓' : ''}
            </button>
          ))}
        </div>
        {rows.map((t) => (
          <Link
            key={t.roster_id}
            to={`/league/${leagueId}/team/${t.roster_id}`}
            className={`needs-row${t.roster_id === myId ? ' is-me' : ''}`}
            role="row"
          >
            <span className="needs-team-cell" role="cell">
              <span className="needs-team-name">{t.display_name}</span>
              <span className="needs-team-window">{t.contention_category}</span>
            </span>
            {POS.map((p) => {
              const r = t.positional_rank?.[p]
              return (
                <span
                  key={p}
                  role="cell"
                  className={`needs-cell${sortPos === p ? ' on' : ''}`}
                  style={cellStyle(r, n)}
                  title={r ? `${t.display_name}: #${r} of ${n} at ${p}` : undefined}
                >
                  {r ? `#${r}` : '—'}
                </span>
              )
            })}
          </Link>
        ))}
      </div>
      <div className="needs-legend">
        <span className="needs-legend-swatch" style={cellStyle(1, 12)} /> Strength
        <span className="needs-legend-swatch" style={cellStyle(6, 12)} /> Middle
        <span className="needs-legend-swatch" style={cellStyle(12, 12)} /> Need
      </div>
    </div>
  )
}
