import { useEffect, useState, useMemo, useRef } from 'react'
import { useParams, Link, useSearchParams, useLocation } from 'react-router-dom'
import { getMyRosterId } from '../utils/myTeam'
import { api } from '../api/client'
import ShareTradeButton from '../components/ShareTradeButton'

const ROUND_LABEL = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th' }
const POS_COLOR = { QB: '#e05c5c', RB: '#5cb8e0', WR: '#01d9ac', TE: '#e0a45c', PK: '#888' }
const POS_ORDER = { QB: 0, RB: 1, WR: 2, TE: 3, K: 4, DEF: 5 }
const fmt = (n) => n?.toLocaleString() ?? '—'
const fmtDelta = (n) => (n >= 0 ? '+' : '') + n?.toLocaleString()

function pickUid(pick) {
  return `pick_${pick.season}_${pick.round}_${pick.original_roster_id}`
}

function pickAsset(pick) {
  const label = ROUND_LABEL[pick.round] ?? `Rd ${pick.round}`
  const slot = pick.projected_slot ? ` (~${pick.projected_slot})` : ''
  const from = !pick.own_pick ? ` · ${pick.original_owner_name}` : ''
  return {
    sleeper_id: pickUid(pick),
    name: `${pick.season} ${label}${slot}${from}`,
    position: 'PK',
    fc_value: pick.fc_value || 0,
  }
}

function PlayerSearch({ leaguePlayers, addedIds, onAdd, searchablePicks = [], teamPlayers = [] }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const inputRef = useRef(null)

  const suggestions = useMemo(() => {
    if (!query.trim()) return []
    const q = query.toLowerCase()
    const players = leaguePlayers
      .filter((p) => !addedIds.has(p.sleeper_id) && p.name.toLowerCase().includes(q))
    const picks = searchablePicks
      .filter((p) => !addedIds.has(p.sleeper_id) && p.name.toLowerCase().includes(q))
    return [...picks, ...players].slice(0, 8)
  }, [query, leaguePlayers, addedIds, searchablePicks])

  // When no query, show the selected team's roster; when typing, show search results
  const displayList = query.trim()
    ? suggestions
    : teamPlayers.filter(p => !addedIds.has(p.sleeper_id))

  function handleSelect(player) {
    onAdd(
      { sleeper_id: player.sleeper_id, name: player.name, position: player.position, fc_value: player.fc_value },
      player.roster_id,
      player.display_name,
    )
    setQuery('')
    setOpen(false)
    inputRef.current?.focus()
  }

  return (
    <div className="eval-search-wrap search-expand">
      <input
        ref={inputRef}
        className="eval-search-input"
        placeholder={teamPlayers.length ? 'Pick from roster or type to search…' : 'Search player by name…'}
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && displayList.length > 0 && (
        <div className="eval-search-dropdown">
          {displayList.map((p) => (
            <button key={p.sleeper_id} className="eval-suggestion" onMouseDown={() => handleSelect(p)}>
              <span className="eval-sug-pos" style={{ background: POS_COLOR[p.position] || '#666' }}>
                {p.position}
              </span>
              <span className="eval-sug-name">{p.name}</span>
              {query.trim() && <span className="eval-sug-team">{p.display_name}</span>}
              <span className="eval-sug-val">{fmt(p.fc_value)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function SidePanel({ label, assets, teamContext, onAdd, onRemove, leaguePlayers, teamsData }) {
  const [pickOpen, setPickOpen] = useState(false)
  const [manualTeam, setManualTeam] = useState(null)
  const addedIds = useMemo(() => new Set(assets.map((a) => a.sleeper_id)), [assets])

  // teamContext is set by the first player added; manualTeam lets picks be added first
  const effectiveTeam = teamContext || manualTeam

  useEffect(() => { if (teamContext) setManualTeam(null) }, [teamContext])

  const teamPicks = useMemo(() => {
    if (!effectiveTeam) return []
    const team = teamsData.find((t) => t.roster_id === effectiveTeam.roster_id)
    return team?.roster_data?.picks || []
  }, [effectiveTeam, teamsData])

  const availablePicks = teamPicks.filter((p) => !addedIds.has(pickUid(p)))

  const teamPlayers = useMemo(() => {
    if (!effectiveTeam) return []
    return leaguePlayers
      .filter(p => p.roster_id === effectiveTeam.roster_id)
      .sort((a, b) => {
        const pa = POS_ORDER[a.position] ?? 99
        const pb = POS_ORDER[b.position] ?? 99
        if (pa !== pb) return pa - pb
        return (b.fc_value || 0) - (a.fc_value || 0)
      })
  }, [effectiveTeam, leaguePlayers])
  const total = assets.reduce((s, a) => s + (a.fc_value || 0), 0)

  return (
    <div className="eval-side">
      <div className="eval-side-header">
        <span className="eval-side-label">{label}</span>
        {effectiveTeam && <span className="eval-side-team">{effectiveTeam.display_name}</span>}
      </div>

      {/* Team selector — only shown when no player has set the team yet */}
      {!teamContext && (
        <select
          className="eval-team-select"
          value={manualTeam?.roster_id ?? ''}
          onChange={e => {
            const t = teamsData.find(t => t.roster_id === +e.target.value)
            setManualTeam(t ? { roster_id: t.roster_id, display_name: t.display_name } : null)
          }}
        >
          <option value="">Select team for picks…</option>
          {teamsData.map(t => (
            <option key={t.roster_id} value={t.roster_id}>{t.display_name}</option>
          ))}
        </select>
      )}

      <PlayerSearch
        leaguePlayers={leaguePlayers}
        addedIds={addedIds}
        onAdd={onAdd}
        teamPlayers={teamPlayers}
        searchablePicks={effectiveTeam ? availablePicks.map(p => ({
          ...pickAsset(p),
          roster_id: effectiveTeam.roster_id,
          display_name: effectiveTeam.display_name,
        })) : []}
      />

      {effectiveTeam && availablePicks.length > 0 && (
        <div className="eval-pick-wrap">
          <button className="eval-add-pick-btn" onClick={() => setPickOpen((v) => !v)}>
            + Add Pick {pickOpen ? '▲' : '▼'}
          </button>
          {pickOpen && (
            <div className="eval-pick-dropdown">
              {availablePicks.map((p, i) => (
                <button
                  key={i}
                  className="eval-pick-option"
                  onClick={() => { onAdd(pickAsset(p), effectiveTeam?.roster_id, effectiveTeam?.display_name); setPickOpen(false) }}
                >
                  <span className="eval-pick-label">
                    {p.season} {ROUND_LABEL[p.round] ?? `Rd ${p.round}`}
                    {p.projected_slot && ` (~${p.projected_slot})`}
                    {!p.own_pick && ` · from ${p.original_owner_name}`}
                  </span>
                  <span className="eval-pick-val">{fmt(p.fc_value)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="eval-assets">
        {assets.length === 0
          ? <div className="eval-empty-side">No assets added yet</div>
          : assets.map((a) => (
            <div key={a.sleeper_id} className="eval-asset-chip">
              <span className="eval-chip-pos" style={{ background: POS_COLOR[a.position] || '#666' }}>
                {a.position}
              </span>
              <span className="eval-chip-name">{a.name}</span>
              <span className="eval-chip-val">{fmt(a.fc_value)}</span>
              <button className="eval-chip-remove" onClick={() => onRemove(a.sleeper_id)}>✕</button>
            </div>
          ))
        }
      </div>

      {assets.length > 0 && (
        <div className="eval-side-total">Total: <strong>{fmt(total)}</strong></div>
      )}
    </div>
  )
}

const CONTENTION_BLURB = {
  'Championship Window': 'in their Championship Window — adding proven production fits',
  'Sustainable Contender': 'a Sustainable Contender — balancing present and future',
  'Win-Now Push': 'making a Win-Now Push — proven starters are the goal',
  'Ascending': 'Ascending — adding young talent accelerates the build',
  'Treading Water': 'Treading Water — direction of this trade matters',
  'Full Rebuild': 'in a Full Rebuild — picks and youth are ideal here',
  'Retooling': 'Retooling — young assets fit the timeline',
  'Fire Sale': 'in Fire Sale mode — moving veterans for future capital makes sense',
}

function posContext(receivedAssets, posRank, teamName, n) {
  if (!n) return []
  const positions = [...new Set(receivedAssets.filter((a) => a.position !== 'PK').map((a) => a.position))]
  return positions.flatMap((pos) => {
    const rank = posRank?.[pos]
    if (!rank) return []
    const third = Math.ceil(n / 3)
    const tier = rank <= third ? 'strength' : rank > n - third ? 'need' : 'depth'
    const suffix =
      tier === 'need' ? `fills a need (ranked #${rank} of ${n})`
      : tier === 'strength' ? `already a strength (ranked #${rank} of ${n})`
      : `adds depth (ranked #${rank} of ${n})`
    return [`${teamName} receives ${pos} — ${suffix}`]
  })
}

function SweetenerPanel({ gap, teamName, candidates, onAdd }) {
  return (
    <div className="eval-sweetener">
      <div className="eval-sweetener-header">
        <span className="eval-sweetener-title">To even this trade, {teamName} could add</span>
        <span className="eval-sweetener-gap">Gap: {fmt(gap)}</span>
      </div>
      <div className="eval-sweetener-list">
        {candidates.map((c) => {
          const pct = Math.round((c.fc_value / gap) * 100)
          const pctLabel = pct >= 80 && pct <= 125 ? '~evens it'
            : pct < 80 ? `covers ${pct}%`
            : `${pct - 100}% over`
          const pctClass = pct >= 80 && pct <= 125 ? 'sug-even'
            : pct < 80 ? 'sug-under'
            : 'sug-over'
          return (
            <button key={c.sleeper_id} className="eval-sweetener-item" onClick={() => onAdd(c)}>
              <span className="eval-chip-pos" style={{ background: POS_COLOR[c.position] || '#666' }}>
                {c.position}
              </span>
              <span className="eval-sweetener-name">{c.name}</span>
              <span className="eval-sweetener-val">{fmt(c.fc_value)}</span>
              <span className={`eval-sweetener-pct ${pctClass}`}>{pctLabel}</span>
              <span className="eval-sweetener-add">+ Add</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function AnalysisPanel({ analysis, sideA, sideB }) {
  const {
    value_a_gives, value_b_gives, value_delta,
    lineup_delta_a, lineup_delta_b, breakdown_a, breakdown_b,
    avg_age_a_gives, avg_age_b_gives,
    team_a_name, team_b_name,
    contention_a, contention_b,
    positional_rank_a, positional_rank_b,
    num_teams, is_win_win, winner,
  } = analysis

  const fairness = value_delta < 200 ? 'Fair ✓' : value_delta < 500 ? 'Close ~' : 'Lopsided ⚠'
  const fairnessClass = value_delta < 200 ? 'fair' : value_delta < 500 ? 'close' : 'lopsided'

  const verdictText = is_win_win
    ? 'Win-Win'
    : winner === 'a' ? `${team_a_name} Wins`
    : winner === 'b' ? `${team_b_name} Wins`
    : 'About Even'
  const verdictClass = is_win_win ? 'verdict-winwin'
    : winner === 'even' ? 'verdict-even'
    : 'verdict-winner'

  // Age context
  let ageNote = null
  if (avg_age_a_gives != null && avg_age_b_gives != null) {
    const diff = avg_age_b_gives - avg_age_a_gives
    if (Math.abs(diff) >= 0.5) {
      const younger = diff > 0 ? team_a_name : team_b_name
      ageNote = `${younger} receives assets ${Math.abs(diff).toFixed(1)} yrs younger on average`
    }
  }

  const posA = posContext(sideB, positional_rank_a, team_a_name, num_teams)
  const posB = posContext(sideA, positional_rank_b, team_b_name, num_teams)

  const contextLines = [
    ageNote,
    ...posA,
    ...posB,
    contention_a && CONTENTION_BLURB[contention_a] ? `${team_a_name} is ${CONTENTION_BLURB[contention_a]}` : null,
    contention_b && CONTENTION_BLURB[contention_b] ? `${team_b_name} is ${CONTENTION_BLURB[contention_b]}` : null,
  ].filter(Boolean)

  return (
    <div className="eval-analysis">
      <div className={`eval-verdict ${verdictClass}`}>
        {is_win_win && <span className="eval-verdict-icon">🤝 </span>}
        {verdictText}
      </div>

      <div className="eval-metrics">
        <div className="eval-metric-block">
          <div className="eval-metric-header">
            <span className="eval-metric-label">Asset Value</span>
            <span className={`eval-fairness eval-fairness-${fairnessClass}`}>Δ {fmt(value_delta)} — {fairness}</span>
          </div>
          <div className="eval-metric-sides">
            <div className="eval-metric-team">
              <span className="eval-metric-team-name">{team_a_name}</span>
              <span className="eval-metric-val">{fmt(value_a_gives)}</span>
            </div>
            <div className="eval-metric-team eval-metric-team-right">
              <span className="eval-metric-team-name">{team_b_name}</span>
              <span className="eval-metric-val">{fmt(value_b_gives)}</span>
            </div>
          </div>
        </div>

        <div className="eval-metric-block">
          <div className="eval-metric-header">
            <span className="eval-metric-label">Lineup Impact</span>
          </div>
          <div className="eval-metric-sides">
            <div className="eval-metric-team">
              <span className="eval-metric-team-name">{team_a_name}</span>
              <span className={lineup_delta_a > 0 ? 'eval-pos' : lineup_delta_a < 0 ? 'eval-neg' : 'eval-neu'}>
                {lineup_delta_a > 0 ? '▲' : lineup_delta_a < 0 ? '▼' : '~'} {fmtDelta(lineup_delta_a)}
              </span>
            </div>
            <div className="eval-metric-team eval-metric-team-right">
              <span className="eval-metric-team-name">{team_b_name}</span>
              <span className={lineup_delta_b > 0 ? 'eval-pos' : lineup_delta_b < 0 ? 'eval-neg' : 'eval-neu'}>
                {lineup_delta_b > 0 ? '▲' : lineup_delta_b < 0 ? '▼' : '~'} {fmtDelta(lineup_delta_b)}
              </span>
            </div>
          </div>
          {(Math.abs(breakdown_a.starters_lost) >= 50 || Math.abs(breakdown_a.starters_gained) >= 50 ||
            Math.abs(breakdown_b.starters_lost) >= 50 || Math.abs(breakdown_b.starters_gained) >= 50) && (
            <div className="eval-breakdown-row">
              <div className="eval-breakdown-side">
                {Math.abs(breakdown_a.starters_gained - breakdown_a.starters_lost) >= 50 && (
                  <span className={(breakdown_a.starters_gained - breakdown_a.starters_lost) > 0 ? 'eval-pos' : 'eval-neg'}>
                    Starter quality {fmtDelta(breakdown_a.starters_gained - breakdown_a.starters_lost)}
                  </span>
                )}
                {Math.abs(breakdown_a.bench_gained - breakdown_a.bench_lost) >= 50 && (
                  <span className={(breakdown_a.bench_gained - breakdown_a.bench_lost) > 0 ? 'eval-pos' : 'eval-neg'}>
                    Bench {fmtDelta(breakdown_a.bench_gained - breakdown_a.bench_lost)}
                  </span>
                )}
              </div>
              <div className="eval-breakdown-side eval-breakdown-side-right">
                {Math.abs(breakdown_b.starters_gained - breakdown_b.starters_lost) >= 50 && (
                  <span className={(breakdown_b.starters_gained - breakdown_b.starters_lost) > 0 ? 'eval-pos' : 'eval-neg'}>
                    Starter quality {fmtDelta(breakdown_b.starters_gained - breakdown_b.starters_lost)}
                  </span>
                )}
                {Math.abs(breakdown_b.bench_gained - breakdown_b.bench_lost) >= 50 && (
                  <span className={(breakdown_b.bench_gained - breakdown_b.bench_lost) > 0 ? 'eval-pos' : 'eval-neg'}>
                    Bench {fmtDelta(breakdown_b.bench_gained - breakdown_b.bench_lost)}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {(avg_age_a_gives != null || avg_age_b_gives != null) && (
          <div className="eval-metric-block">
            <div className="eval-metric-header">
              <span className="eval-metric-label">Avg Age Given</span>
            </div>
            <div className="eval-metric-sides">
              <div className="eval-metric-team">
                <span className="eval-metric-team-name">{team_a_name}</span>
                <span>{avg_age_a_gives != null ? `${avg_age_a_gives} yrs` : '—'}</span>
              </div>
              <div className="eval-metric-team eval-metric-team-right">
                <span className="eval-metric-team-name">{team_b_name}</span>
                <span>{avg_age_b_gives != null ? `${avg_age_b_gives} yrs` : '—'}</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {contextLines.length > 0 && (
        <div className="eval-context">
          {contextLines.map((line, i) => (
            <div key={i} className="eval-context-line">• {line}</div>
          ))}
        </div>
      )}
    </div>
  )
}

export default function TradeEvaluator() {
  const { leagueId } = useParams()
  const [leaguePlayers, setLeaguePlayers] = useState([])
  const [teamsData, setTeamsData] = useState([])
  const [sideA, setSideA] = useState([])
  const [sideB, setSideB] = useState([])
  const [teamA, setTeamA] = useState(null)
  const [teamB, setTeamB] = useState(null)
  const [analysis, setAnalysis] = useState(null)
  const [evalLoading, setEvalLoading] = useState(false)
  const analysisRef = useRef(null)
  const [searchParams] = useSearchParams()
  const getParam = searchParams.get('get')
  const appliedGet = useRef(null)

  const location = useLocation()
  const tweak = location.state?.tweak
  const [fromIdea, setFromIdea] = useState(false)

  // "Tweak this trade" on a trade idea opens here with both sides filled in.
  useEffect(() => {
    if (!tweak) return
    setSideA(tweak.a_gives || [])
    setSideB(tweak.b_gives || [])
    setTeamA(tweak.team_a)
    setTeamB(tweak.team_b)
    setFromIdea(true)
  }, [tweak])

  useEffect(() => {
    api.getLeaguePlayers(leagueId).then(setLeaguePlayers).catch(() => {})
    api.getLeague(leagueId).then((d) => setTeamsData(d.teams || [])).catch(() => {})
  }, [leagueId])

  // ?get=<id> (from the league player finder): that player goes on Side B and,
  // when we know which team is yours, Side A opens on your roster.
  useEffect(() => {
    if (!getParam || appliedGet.current === getParam || !leaguePlayers.length || !teamsData.length) return
    appliedGet.current = getParam
    const p = leaguePlayers.find((lp) => lp.sleeper_id === getParam)
    if (!p) return
    setSideB([{ sleeper_id: p.sleeper_id, name: p.name, position: p.position, fc_value: p.fc_value }])
    setTeamB({ roster_id: p.roster_id, display_name: p.display_name || `Team ${p.roster_id}` })
    const myId = getMyRosterId(leagueId, teamsData)
    const mine = myId && myId !== p.roster_id && teamsData.find((t) => t.roster_id === myId)
    if (mine) setTeamA({ roster_id: mine.roster_id, display_name: mine.display_name })
  }, [getParam, leaguePlayers, teamsData, leagueId])

  // Re-evaluate whenever sides or teams change
  useEffect(() => {
    if (!teamA || !teamB || sideA.length === 0 || sideB.length === 0) {
      setAnalysis(null)
      return
    }
    setEvalLoading(true)
    api.evaluateTrade(leagueId, {
      a_roster_id: teamA.roster_id,
      b_roster_id: teamB.roster_id,
      a_gives: sideA,
      b_gives: sideB,
    })
      .then((result) => {
        setAnalysis(result)
        setTimeout(() => analysisRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100)
      })
      .catch(() => setAnalysis(null))
      .finally(() => setEvalLoading(false))
  }, [leagueId, teamA?.roster_id, teamB?.roster_id, sideA, sideB])

  function handleAddA(asset, rosterId, displayName) {
    setSideA((prev) => prev.some((a) => a.sleeper_id === asset.sleeper_id) ? prev : [...prev, asset])
    if (!teamA && rosterId) setTeamA({ roster_id: rosterId, display_name: displayName || `Team ${rosterId}` })
  }

  function handleAddB(asset, rosterId, displayName) {
    setSideB((prev) => prev.some((a) => a.sleeper_id === asset.sleeper_id) ? prev : [...prev, asset])
    if (!teamB && rosterId) setTeamB({ roster_id: rosterId, display_name: displayName || `Team ${rosterId}` })
  }

  function handleRemoveA(sleeperId) {
    setSideA((prev) => {
      const next = prev.filter((a) => a.sleeper_id !== sleeperId)
      if (next.length === 0) setTeamA(null)
      return next
    })
  }

  function handleRemoveB(sleeperId) {
    setSideB((prev) => {
      const next = prev.filter((a) => a.sleeper_id !== sleeperId)
      if (next.length === 0) setTeamB(null)
      return next
    })
  }

  function clearAll() {
    setFromIdea(false)
    setSideA([]); setSideB([])
    setTeamA(null); setTeamB(null)
    setAnalysis(null)
  }

  const sweetener = useMemo(() => {
    if (!analysis || analysis.value_delta < 200) return null
    const gap = analysis.value_delta
    // Whoever gave LESS raw value needs to sweeten the deal
    const behindSide = analysis.value_a_gives < analysis.value_b_gives ? 'a' : 'b'
    const behindRosterId = behindSide === 'a' ? teamA?.roster_id : teamB?.roster_id
    const behindName = behindSide === 'a' ? analysis.team_a_name : analysis.team_b_name
    if (!behindRosterId) return null

    const alreadyIn = new Set([...sideA, ...sideB].map((a) => a.sleeper_id))

    const players = leaguePlayers.filter(
      (p) => p.roster_id === behindRosterId && !alreadyIn.has(p.sleeper_id) &&
             p.fc_value >= gap * 0.2 && p.fc_value <= gap * 4
    )

    const team = teamsData.find((t) => t.roster_id === behindRosterId)
    const picks = (team?.roster_data?.picks || [])
      .map(pickAsset)
      .filter((p) => !alreadyIn.has(p.sleeper_id) && p.fc_value >= gap * 0.2 && p.fc_value <= gap * 4)

    const candidates = [...players, ...picks]
      .map((c) => ({ ...c, closeness: Math.abs(c.fc_value - gap) }))
      .sort((a, b) => a.closeness - b.closeness)
      .slice(0, 5)

    if (!candidates.length) return null
    return { gap, teamName: behindName, side: behindSide, candidates }
  }, [analysis, leaguePlayers, teamsData, sideA, sideB, teamA, teamB])

  const ready = teamA && teamB && sideA.length > 0 && sideB.length > 0

  return (
    <div className="eval-page">
      <div className="profile-nav">
        <Link to={`/league/${leagueId}`} className="btn btn-secondary btn-sm">← League Home</Link>
        <Link to={`/league/${leagueId}/trades`} className="btn btn-secondary btn-sm">Trade Ideas</Link>
        {(sideA.length > 0 || sideB.length > 0) && (
          <button className="btn btn-sm" style={{ marginLeft: 'auto' }} onClick={clearAll}>Clear All</button>
        )}
      </div>

      <h1 className="page-title">Trade Evaluator</h1>
      {fromIdea ? (
        <p className="page-sub tweak-note">Loaded from a trade idea. Add or remove anyone to build your counter, and the analysis updates as you go.</p>
      ) : (
        <p className="page-sub">Search any player by name — their team populates automatically.</p>
      )}

      <div className="eval-builder">
        <SidePanel
          label="Side A gives"
          assets={sideA}
          teamContext={teamA}
          onAdd={handleAddA}
          onRemove={handleRemoveA}
          leaguePlayers={leaguePlayers}
          teamsData={teamsData}
        />

        <div className="eval-divider">⇄</div>

        <SidePanel
          label="Side B gives"
          assets={sideB}
          teamContext={teamB}
          onAdd={handleAddB}
          onRemove={handleRemoveB}
          leaguePlayers={leaguePlayers}
          teamsData={teamsData}
        />
      </div>

      {!ready && sideA.length === 0 && sideB.length === 0 && (
        <p className="eval-placeholder">Add players to both sides to see the full analysis.</p>
      )}

      {evalLoading && <p className="eval-placeholder">Evaluating…</p>}

      {!evalLoading && analysis && (
        <div ref={analysisRef}>
        <AnalysisPanel analysis={analysis} sideA={sideA} sideB={sideB} />
        <div className="eval-share-row">
          <ShareTradeButton label="Share this trade" build={() => {
            const d = analysis.value_delta
            const verdict = analysis.is_win_win ? 'Win-Win'
              : analysis.winner === 'a' ? `${analysis.team_a_name} wins`
              : analysis.winner === 'b' ? `${analysis.team_b_name} wins` : 'About even'
            return {
              title: 'Trade check',
              verdict,
              verdictTone: analysis.is_win_win || d < 200 ? 'good' : d < 500 ? 'warn' : 'bad',
              delta: d,
              sides: [
                { team: analysis.team_a_name, assets: sideA },
                { team: analysis.team_b_name, assets: sideB },
              ],
            }
          }} />
        </div>
        </div>
      )}

      {!evalLoading && sweetener && (
        <SweetenerPanel
          gap={sweetener.gap}
          teamName={sweetener.teamName}
          candidates={sweetener.candidates}
          onAdd={(asset) => sweetener.side === 'a' ? handleAddA(asset, null, null) : handleAddB(asset, null, null)}
        />
      )}
    </div>
  )
}
