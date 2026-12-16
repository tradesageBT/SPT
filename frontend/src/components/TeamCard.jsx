import { Link } from 'react-router-dom'
import { contentionClass } from '../utils/contention'

const fmt = (n) => n?.toLocaleString() ?? '—'

const POSITIONS = ['QB', 'RB', 'WR', 'TE']

function RankTag({ pos, rank, n }) {
  const third = Math.ceil(n / 3)
  const cls = rank <= third ? 'rank-tag-top' : rank > n - third ? 'rank-tag-bot' : 'rank-tag-mid'
  return (
    <span className={`rank-tag ${cls}`}>
      {pos} <strong>#{rank}</strong>
    </span>
  )
}

const CUSTOM_BADGES = {
  mchakiry: { label: 'Ass until 2027 Rookie Draft', cls: 'winnow' },
}

function ConventionBadge({ category, username }) {
  const custom = CUSTOM_BADGES[username?.toLowerCase()]
  if (custom) return <span className={`contention-badge ${custom.cls}`}>{custom.label}</span>
  return <span className={`contention-badge ${contentionClass(category)}`}>{category}</span>
}

export default function TeamCard({ team, rank, maxValue, leagueId, rankMode = 'dynasty', hasSeasonData = false, basePath = 'league', valueDelta }) {
  const isRedraft = rankMode === 'redraft'
  const barPct = maxValue ? Math.round((team.total_value / maxValue) * 100) : 0
  const playerPct = team.total_value
    ? Math.round((team.player_value / team.total_value) * 100)
    : 0
  const pickPct = 100 - playerPct

  const posRank = team.positional_rank || {}
  const n = posRank.n || 0

  return (
    <Link to={`/${basePath}/${leagueId}/team/${team.roster_id}`} className="team-card">
      <div className="team-card-rank">#{rank}</div>

      <div className="team-card-info">
        {team.avatar && (
          <img
            className="team-avatar-sm"
            src={`https://sleepercdn.com/avatars/thumbs/${team.avatar}`}
            alt={team.display_name}
          />
        )}
        <div>
          <div className="team-name">{team.display_name}</div>
          {!isRedraft && (
            <ConventionBadge category={team.contention_category} username={team.display_name} />
          )}
          {isRedraft && team.strength_tier && (
            <span className={`contention-badge tier-${team.strength_tier.toLowerCase()}`}>
              {team.strength_tier}
            </span>
          )}
        </div>
      </div>

      <div className="team-card-value">
        {isRedraft ? (
          <>
            <div className="team-card-value-row">
              <div className="value-total">{fmt(team.total_value)}</div>
              {(team.wins != null && (team.wins > 0 || team.losses > 0)) && (
                <span className="team-record">
                  {team.wins}–{team.losses}{team.ties > 0 ? `–${team.ties}` : ''}
                </span>
              )}
            </div>
            <div className="value-bar-wrap">
              <div className="value-bar">
                <div className="value-bar-fill" style={{ width: `${barPct}%` }} />
              </div>
            </div>
            <div className="value-split">
              <span className="split-current">Starters {fmt(team.starter_value)}</span>
              <span className="split-future">Bench {fmt(team.bench_value)}</span>
            </div>
          </>
        ) : rankMode === 'season' ? (
          <>
            {hasSeasonData ? (
              <div className="team-card-value-row">
                <div className={`value-total season-record-primary${(team.wins || 0) > (team.losses || 0) ? ' record-win' : (team.wins || 0) < (team.losses || 0) ? ' record-loss' : ''}`}>
                  {team.wins ?? 0}–{team.losses ?? 0}{(team.ties || 0) > 0 ? `–${team.ties}` : ''}
                </div>
                <span className="team-record">{fmt(Math.round(team.fpts || 0))} pts</span>
              </div>
            ) : (
              <div className="team-card-value-row">
                <div className="value-total">{fmt(team.redraft_starter_value || team.starter_value)}</div>
                <span className="team-record projected-label">Projected</span>
              </div>
            )}
            <div className="value-split">
              <span className="split-current">{hasSeasonData ? `Dynasty: ${fmt(team.total_value)}` : 'Redraft starter value'}</span>
            </div>
          </>
        ) : (
          <>
            <div className="team-card-value-row">
              <div className="value-total">
                {fmt(team.total_value)}
                {Math.abs(valueDelta || 0) >= 100 && (
                  <span className={`team-value-delta ${valueDelta > 0 ? 'slv-up' : 'slv-down'}`} title="Change since your last visit">
                    {valueDelta > 0 ? '▲' : '▼'} {Math.abs(Math.round(valueDelta)).toLocaleString()}
                  </span>
                )}
              </div>
              {(team.wins != null && (team.wins > 0 || team.losses > 0)) && (
                <span className="team-record">
                  {team.wins}–{team.losses}{team.ties > 0 ? `–${team.ties}` : ''}
                </span>
              )}
            </div>
            <div className="value-bar-wrap">
              <div className="value-bar">
                <div className="value-bar-fill" style={{ width: `${barPct}%` }} />
              </div>
            </div>
            <div className="value-split">
              <span className="split-current">{playerPct}% Players</span>
              <span className="split-future">{pickPct}% Picks</span>
            </div>
          </>
        )}
      </div>

      <div className="team-card-positions">
        {n > 0 && POSITIONS.filter((pos) => posRank[pos] != null).map((pos) => (
          <RankTag key={pos} pos={pos} rank={posRank[pos]} n={n} />
        ))}
      </div>
    </Link>
  )
}
