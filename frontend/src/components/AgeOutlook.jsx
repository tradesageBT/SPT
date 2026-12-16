import { ageWindow } from '../utils/ageWindow'

const fmt = (n) => n?.toLocaleString() ?? '—'
const REBUILD = ['Full Rebuild', 'Retooling', 'Ascending', 'Fire Sale']
const CONTEND = ['Championship Window', 'All-In', 'Win-Now Push', 'Sustainable Contender']

function advice(category, sellCount) {
  if (!sellCount) return 'No one is near the age where value usually drops.'
  if (REBUILD.includes(category)) return `This team is ${category}, so selling aging players now fits the plan.`
  if (CONTEND.includes(category)) return `This team is in ${category} mode, so these players may be worth keeping for a title run. Know what you'd lose by waiting.`
  return 'Decide which direction this team is going before these players lose more value.'
}

export default function AgeOutlook({ players = [], category }) {
  const tagged = players
    .map((p) => ({ p, w: ageWindow(p) }))
    .filter((x) => x.w)
  const sell = tagged.filter((x) => x.w.key === 'sell' || x.w.key === 'past')
    .sort((a, b) => (b.p.fc_value || 0) - (a.p.fc_value || 0))
  const rising = tagged.filter((x) => x.w.key === 'rising')
  const atRisk = sell.reduce((s, x) => s + (x.p.fc_value || 0), 0)
  const total = players.reduce((s, p) => s + (p.fc_value || 0), 0) || 1

  return (
    <div className="age-outlook">
      <div className="age-outlook-head">
        <h2 className="section-title" style={{ margin: 0 }}>Age outlook</h2>
        <div className="age-outlook-stats">
          <span><b className="age-stat-sell">{sell.length}</b> to sell soon</span>
          <span><b className="age-stat-rise">{rising.length}</b> rising</span>
          <span><b>{Math.round((atRisk / total) * 100)}%</b> of player value at risk</span>
        </div>
      </div>
      <p className="age-outlook-advice">{advice(category, sell.length)}</p>
      {sell.length > 0 && (
        <div className="age-outlook-list">
          {sell.slice(0, 6).map(({ p, w }) => (
            <div key={p.sleeper_id} className="age-outlook-row">
              <span className={`age-badge age-${w.key}`}>{w.label}</span>
              <span className="age-outlook-name">{p.name}</span>
              <span className="age-outlook-meta">{p.position} · {p.age}y</span>
              <span className="age-outlook-val">{fmt(p.fc_value)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
