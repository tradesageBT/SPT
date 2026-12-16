const POS_COLOR = { QB: '#e05c5c', RB: '#5cb8e0', WR: '#01d9ac', TE: '#e0a45c' }
const fmtD = (n) => (n > 0 ? '+' : '−') + Math.abs(Math.round(n)).toLocaleString()

function when(ts) {
  const d = new Date(ts)
  const days = Math.round((Date.now() - ts) / 86400000)
  if (days <= 0) return 'earlier today'
  if (days === 1) return 'yesterday'
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'long' })
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function Mover({ m, teamName }) {
  const p = m.player || {}
  return (
    <div className="slv-mover">
      <span className="slv-pos" style={{ background: POS_COLOR[p.position] || '#666' }}>{p.position}</span>
      <span className="slv-name">{p.name}</span>
      <span className="slv-owner">{teamName(m.rosterId)}</span>
      <span className={`slv-delta ${m.delta > 0 ? 'slv-up' : 'slv-down'}`}>{fmtD(m.delta)}</span>
    </div>
  )
}

export default function SinceLastVisit({ diff, teams, onDismiss }) {
  if (!diff) return null
  const { risers, fallers, teamDelta, since } = diff
  const teamName = (rid) => teams.find((t) => t.roster_id === Number(rid))?.display_name ?? `Team ${rid}`
  const teamMoves = Object.entries(teamDelta).filter(([, d]) => Math.abs(d) >= 300).sort((a, b) => b[1] - a[1])
  if (!risers.length && !fallers.length && !teamMoves.length) {
    return <div className="slv slv-quiet">No big value moves since you looked {when(since)}.</div>
  }
  const best = teamMoves[0], worst = teamMoves[teamMoves.length - 1]
  return (
    <div className="slv">
      <div className="slv-head">
        <span className="slv-title">Since you looked {when(since)}</span>
        {onDismiss && <button className="slv-x" onClick={onDismiss} aria-label="Hide">✕</button>}
      </div>
      {best && (
        <div className="slv-teams">
          <span><b>{teamName(best[0])}</b> <span className="slv-delta slv-up">{fmtD(best[1])}</span></span>
          {worst && worst !== best && worst[1] < 0 && <span><b>{teamName(worst[0])}</b> <span className="slv-delta slv-down">{fmtD(worst[1])}</span></span>}
        </div>
      )}
      <div className="slv-cols">
        {risers.length > 0 && <div className="slv-col"><div className="slv-col-label slv-up">Rising</div>{risers.map((m) => <Mover key={m.player?.sleeper_id} m={m} teamName={teamName} />)}</div>}
        {fallers.length > 0 && <div className="slv-col"><div className="slv-col-label slv-down">Falling</div>{fallers.map((m) => <Mover key={m.player?.sleeper_id} m={m} teamName={teamName} />)}</div>}
      </div>
    </div>
  )
}
