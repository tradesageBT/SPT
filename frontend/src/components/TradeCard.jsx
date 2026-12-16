import { Link } from 'react-router-dom'
import { contentionClass } from '../utils/contention'
import ShareTradeButton from './ShareTradeButton'
import { fromIdea } from '../utils/tradeImage'

const fmt = (n) => n?.toLocaleString() ?? '—'
const fmtDelta = (n) => (n >= 0 ? '+' : '') + n?.toLocaleString()
const POS_COLOR = { QB: '#e05c5c', RB: '#5cb8e0', WR: '#01d9ac', TE: '#e0a45c', PK: '#888' }

const CONTENTION_SHORT = {
  'All-In': 'All-In',
  'Championship Window': 'Win Now',
  'Sustainable Contender': 'Contender',
  'Ascending': 'Ascending',
  'Treading Water': 'Neutral',
  'Retooling': 'Retooling',
  'Full Rebuild': 'Rebuild',
}

function avgAge(players) {
  const ages = players.filter((p) => p.position !== 'PK' && p.age).map((p) => p.age)
  return ages.length ? ages.reduce((s, a) => s + a, 0) / ages.length : null
}

function PlayerChip({ player, highlighted, targeted }) {
  const isStarter = player.is_starter
  const isPick = player.position === 'PK'
  return (
    <div className={`player-chip${highlighted ? ' chip-highlighted' : ''}${targeted ? ' chip-targeted' : ''}`}>
      <span className="chip-pos" style={{ background: POS_COLOR[player.position] || '#666' }}>
        {player.position || '?'}
      </span>
      <span className="chip-name">{player.name}</span>
      {targeted && <span className="chip-target" title="On your targets list">★</span>}
      {!isPick && (
        <span className={`chip-role ${isStarter ? 'chip-role-s' : 'chip-role-b'}`}>
          {isStarter ? 'S' : 'B'}
        </span>
      )}
      <span className="chip-val">{fmt(player.fc_value)}</span>
    </div>
  )
}

function LineupTag({ delta }) {
  if (delta == null) return null
  const pos = delta > 0
  const neu = Math.abs(delta) < 200
  return (
    <span className={`lineup-tag ${neu ? 'lineup-neu' : pos ? 'lineup-pos' : 'lineup-neg'}`}>
      {neu ? '~' : pos ? '▲' : '▼'} lineup {fmtDelta(delta)}
    </span>
  )
}

function LineupSummary({ breakdown }) {
  if (!breakdown) return null
  const { starters_lost, bench_lost, starters_gained, bench_gained } = breakdown
  const starterNet = starters_gained - starters_lost
  const benchNet   = bench_gained - bench_lost
  const parts = []
  if (Math.abs(starterNet) >= 50) {
    parts.push(
      <span key="s" className="ls-part">
        <span className="ls-label">Starter quality</span>
        <span className={starterNet > 0 ? 'ls-pos' : 'ls-neg'}>
          {starterNet > 0 ? '+' : ''}{starterNet.toLocaleString()}
        </span>
      </span>
    )
  }
  if (Math.abs(benchNet) >= 50) {
    parts.push(
      <span key="b" className="ls-part">
        <span className="ls-label">Bench</span>
        <span className={benchNet > 0 ? 'ls-pos' : 'ls-neg'}>
          {benchNet > 0 ? '+' : ''}{benchNet.toLocaleString()}
        </span>
      </span>
    )
  }
  if (!parts.length) return null
  return <div className="lineup-summary">{parts}</div>
}

export default function TradeCard({ trade, isRedraft = false, leagueId, highlightId, targetIds, basePath = 'league' }) {
  const delta = trade.value_delta
  const fairness = delta < 200 ? '✓ Fair' : delta < 500 ? '~ Close' : '⚠ Lopsided'
  const fairnessClass = delta < 200 ? 'fair' : delta < 500 ? 'close' : 'lopsided'
  const bothUp = trade.lineup_delta_a > 0 && trade.lineup_delta_b > 0

  const ageA = avgAge(trade.a_gives)
  const ageB = avgAge(trade.b_gives)
  const ageDiff = ageA != null && ageB != null ? Math.abs(ageA - ageB) : 0
  const showAge = !isRedraft && ageDiff >= 0.5
  // Which side receives younger? Side that gives the older players gets younger assets
  const aGetsYounger = showAge && ageA > ageB  // A gives older → A receives younger

  return (
    <div className={`trade-card${bothUp ? ' trade-card-both-up' : ''}`}>
      <div className="trade-header">
        <span className="trade-reason">{trade.reason}</span>
        <div className="trade-header-badges">
          {bothUp && <span className="badge-both-up">Win-Win</span>}
          <span className={`trade-fairness fairness-${fairnessClass}`}>{fairness}</span>
        </div>
      </div>

      <div className="trade-sides">
        <div className="trade-side">
          <div className="trade-side-header">
            <div className="trade-team-block">
              <Link to={`/${basePath}/${leagueId}/team/${trade.team_a.roster_id}`} className="trade-team-name">
                {trade.team_a.display_name}
              </Link>
              {!isRedraft && trade.team_a.contention_category && (
                <span className={`trade-contention-badge contention-badge ${contentionClass(trade.team_a.contention_category)}`}>
                  {CONTENTION_SHORT[trade.team_a.contention_category] ?? trade.team_a.contention_category}
                </span>
              )}
            </div>
            <LineupTag delta={trade.lineup_delta_a} />
          </div>
          <div className="trade-gives-label">gives</div>
          <div className="trade-players">
            {trade.a_gives.map((p, i) => (
              <PlayerChip key={i} player={p} highlighted={highlightId && p.sleeper_id === highlightId} targeted={!!targetIds?.[p.sleeper_id]} />
            ))}
          </div>
          <div className="trade-total">
            Assets: {fmt(trade.value_a_gives)}
            {trade.effective_value_a_gives != null && trade.effective_value_a_gives < trade.value_a_gives && (
              <span className="trade-stack-adj" title="Stack discount applied: multiple players at the same position are worth less combined than their raw FC values suggest">
                {' '}· trade value: <strong>{fmt(trade.effective_value_a_gives)}</strong>
                <span className="trade-stack-penalty"> (−{fmt(trade.value_a_gives - trade.effective_value_a_gives)} stack)</span>
              </span>
            )}
          </div>
          {showAge && ageA != null && (
            <div className={`trade-age-row ${aGetsYounger ? 'trade-age-win' : ''}`}>
              Avg age given: {ageA.toFixed(1)} yrs{aGetsYounger ? ' · receives younger' : ''}
            </div>
          )}
          <LineupSummary breakdown={trade.breakdown_a} />
        </div>

        <div className="trade-arrow">⇄</div>

        <div className="trade-side">
          <div className="trade-side-header">
            <div className="trade-team-block">
              <Link to={`/${basePath}/${leagueId}/team/${trade.team_b.roster_id}`} className="trade-team-name">
                {trade.team_b.display_name}
              </Link>
              {!isRedraft && trade.team_b.contention_category && (
                <span className={`trade-contention-badge contention-badge ${contentionClass(trade.team_b.contention_category)}`}>
                  {CONTENTION_SHORT[trade.team_b.contention_category] ?? trade.team_b.contention_category}
                </span>
              )}
            </div>
            <LineupTag delta={trade.lineup_delta_b} />
          </div>
          <div className="trade-gives-label">gives</div>
          <div className="trade-players">
            {trade.b_gives.map((p, i) => (
              <PlayerChip key={i} player={p} highlighted={highlightId && p.sleeper_id === highlightId} targeted={!!targetIds?.[p.sleeper_id]} />
            ))}
          </div>
          <div className="trade-total">
            Assets: {fmt(trade.value_b_gives)}
            {trade.effective_value_b_gives != null && trade.effective_value_b_gives < trade.value_b_gives && (
              <span className="trade-stack-adj" title="Stack discount applied: multiple players at the same position are worth less combined than their raw FC values suggest">
                {' '}· trade value: <strong>{fmt(trade.effective_value_b_gives)}</strong>
                <span className="trade-stack-penalty"> (−{fmt(trade.value_b_gives - trade.effective_value_b_gives)} stack)</span>
              </span>
            )}
          </div>
          {showAge && ageB != null && (
            <div className={`trade-age-row ${!aGetsYounger ? 'trade-age-win' : ''}`}>
              Avg age given: {ageB.toFixed(1)} yrs{!aGetsYounger ? ' · receives younger' : ''}
            </div>
          )}
          <LineupSummary breakdown={trade.breakdown_b} />
        </div>
      </div>

      <div className="trade-footer">
        <span>Asset delta: <strong>{fmt(delta)}</strong></span>
        <span className="trade-footer-actions">
          {!isRedraft && basePath === 'league' && (
            <Link
              className="tweak-trade-btn"
              to={`/league/${leagueId}/evaluate`}
              state={{ tweak: {
                team_a: { roster_id: trade.team_a.roster_id, display_name: trade.team_a.display_name },
                team_b: { roster_id: trade.team_b.roster_id, display_name: trade.team_b.display_name },
                a_gives: trade.a_gives.map(({ sleeper_id, name, position, fc_value }) => ({ sleeper_id, name, position, fc_value })),
                b_gives: trade.b_gives.map(({ sleeper_id, name, position, fc_value }) => ({ sleeper_id, name, position, fc_value })),
              } }}
            >
              Tweak this trade →
            </Link>
          )}
          <ShareTradeButton build={() => fromIdea(trade, isRedraft)} />
        </span>
      </div>
    </div>
  )
}
