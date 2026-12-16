import { useState, useEffect, useRef, useCallback } from 'react'
import { api } from '../api/client'
import PlayerDetailModal, { InjuryTag } from '../components/PlayerDetailModal'
import GlidePills from '../components/GlidePills'

// Bumped when the default league changes: the saved config is read on mount and
// skips the setup form entirely, so a browser holding last season's league would
// otherwise ignore the new default and open the wrong draft.
const STORAGE_KEY = 'sleeper_draft_config_v2'
// The league this assistant is set up for. Prefilled, but editable — the
// backend accepts any league id and derives its settings the same way.
const DEFAULT_LEAGUE_ID = '1401244151114117120'
const POLL_MS = 5000

const POS_COLORS = {
  QB: '#e05c5c', RB: '#5cb8e0', WR: '#01d9ac', TE: '#e0a45c',
  K: '#8b90b0', DEF: '#666c8a',
}
const POSITIONS = ['ALL', 'QB', 'RB', 'WR', 'TE', 'K', 'DEF']

function PosPill({ pos }) {
  const c = POS_COLORS[pos] || '#8b90b0'
  return (
    <span className="rd-pos-pill" style={{ background: c + '22', color: c, borderColor: c + '55' }}>
      {pos || '?'}
    </span>
  )
}

function TierBadge({ tier }) {
  if (!tier) return null
  const colors = ['#e05c5c', '#e0a45c', '#5cb8e0', '#01d9ac', '#8b90b0']
  const c = colors[Math.min(tier - 1, colors.length - 1)]
  return (
    <span className="rd-tier-badge" style={{ background: c + '22', color: c, borderColor: c + '55' }}>
      T{tier}
    </span>
  )
}

// ── Setup ─────────────────────────────────────────────────────────────────────

// Scoring and roster settings come from the league itself, so this just
// reports what was detected — the only way to confirm the parse is right.
function DetectedSettings({ s }) {
  if (!s) return null
  const ppr = s.ppr === 1 ? 'Full PPR' : s.ppr === 0.5 ? 'Half PPR' : s.ppr ? `${s.ppr} PPR` : 'Standard'
  const st = s.starters || {}
  const slots = [
    st.QB && `${st.QB}QB`, st.RB && `${st.RB}RB`, st.WR && `${st.WR}WR`, st.TE && `${st.TE}TE`,
    s.flex?.flex && `${s.flex.flex}FLEX`,
    s.flex?.sflex && `${s.flex.sflex}SUPERFLEX`,
    s.flex?.wr_rb_flex && `${s.flex.wr_rb_flex}W/R`,
    s.flex?.rec_flex && `${s.flex.rec_flex}W/T`,
    st.K && `${st.K}K`, st.DEF && `${st.DEF}DEF`,
    s.bench && `${s.bench}BN`,
  ].filter(Boolean).join(' · ')
  return (
    <div className="sd-detected">
      <span className="sd-detected-label">Detected from your league</span>
      <span className="sd-detected-line">{ppr} · {slots}</span>
      {s.idp > 0 && (
        <span className="sd-detected-warn">
          {s.idp} IDP slot{s.idp > 1 ? 's' : ''} — those players aren't in the pool
        </span>
      )}
      {s.unknown_slots?.length > 0 && (
        <span className="sd-detected-warn">
          Unrecognised slots ignored: {s.unknown_slots.join(', ')}
        </span>
      )}
    </div>
  )
}

function SetupForm({ onStart }) {
  const [leagueId, setLeagueId] = useState(DEFAULT_LEAGUE_ID)
  const [myRosterId, setMyRosterId] = useState('')
  const [teams, setTeams] = useState([])
  const [detected, setDetected] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    if (!leagueId.trim()) return
    setLoading(true)
    setError('')
    setTeams([])
    setMyRosterId('')
    try {
      const data = await api.getSleeperDraftState(leagueId.trim())
      setTeams(data.teams || [])
      setDetected(data.league_settings || null)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  function start() {
    if (!leagueId || !myRosterId) return
    onStart({ leagueId: leagueId.trim(), myRosterId: parseInt(myRosterId) })
  }

  return (
    <div className="yd-setup-card">
      <div className="yd-setup-title">Sleeper Draft Assistant</div>
      <p className="yd-setup-sub">
        Scoring and roster settings are read from the league — nothing to configure.
      </p>
      <p className="yd-setup-hint">
        Prefilled with your league. To use another, find its id in the URL:
        sleeper.com/leagues/<strong>[LEAGUE ID]</strong>
      </p>

      {error && <div className="rd-error">{error}</div>}

      <label className="yd-label">Sleeper League ID</label>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          className="yd-select"
          placeholder="e.g. 1234567890"
          value={leagueId}
          onChange={e => setLeagueId(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && load()}
          style={{ flex: 1 }}
        />
        <button className="btn btn-secondary" onClick={load} disabled={loading || !leagueId.trim()}>
          {loading ? '…' : 'Load'}
        </button>
      </div>

      <DetectedSettings s={detected} />

      {teams.length > 0 && (
        <>
          <label className="yd-label" style={{ marginTop: 14 }}>Your Team</label>
          <select className="yd-select" value={myRosterId} onChange={e => setMyRosterId(e.target.value)}>
            <option value="">— Select your team —</option>
            {teams.map(t => (
              <option key={t.roster_id} value={t.roster_id}>
                {t.name} (slot {t.draft_slot})
              </option>
            ))}
          </select>
        </>
      )}

      {teams.length > 0 && (
        <button
          className="btn btn-primary"
          style={{ marginTop: 16, width: '100%' }}
          disabled={!myRosterId}
          onClick={start}
        >
          Open Draft Board
        </button>
      )}
    </div>
  )
}


// ── Upcoming picks ────────────────────────────────────────────────────────────
// Left-to-right order from the current pick through your next turn, so you can
// see exactly who is between you and the clock, and what each of them needs.

function PickStrip({ upcoming, myRosterId }) {
  if (!upcoming?.length) return null
  // Trim to your next pick (inclusive). If you're not in it, show a couple of rounds.
  const mineAt = upcoming.findIndex((p, i) => i > 0 && p.roster_id === myRosterId)
  const shown = mineAt > 0 ? upcoming.slice(0, mineAt + 1) : upcoming.slice(0, 12)
  const inRound1 = upcoming[0]?.round === 1

  return (
    <div className="sd-strip-wrap">
      <div className="sd-strip-head">
        <span className="sd-strip-title">Upcoming</span>
        <span className="sd-strip-sub">
          {inRound1
            ? 'Needs appear from round 2 — every roster is empty right now'
            : mineAt > 0
              ? `${mineAt} pick${mineAt > 1 ? 's' : ''} until you're up`
              : 'Next picks'}
        </span>
      </div>
      <div className="sd-strip">
        {shown.map((p, i) => {
          const isMine = p.roster_id === myRosterId
          const isNow = i === 0
          return (
            <div
              key={p.pick_no}
              className={`sd-pick${isNow ? ' sd-pick-now' : ''}${isMine ? ' sd-pick-mine' : ''}`}
            >
              {/* pick_in_round comes from the server, which knows num_teams. This was
                    `(pick_no - 1) % 100`, which only matched in round one. */}
                <div className="sd-pick-no">{p.round}.{String(p.pick_in_round ?? p.pick_no).padStart(2, '0')}</div>
              <div className="sd-pick-team">{isMine ? 'YOU' : p.team_name}</div>
              {p.top_need
                ? <PosPill pos={p.top_need} />
                : <span className="sd-pick-blank">—</span>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// What the team currently picking already has, so their next move is readable.
function RosterCounts({ counts, label }) {
  const order = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF']
  const any = order.some(p => (counts || {})[p])
  return (
    <div className="sd-counts">
      {label && <span className="sd-counts-label">{label}</span>}
      {!any
        ? <span className="sd-counts-empty">no picks yet</span>
        : order.filter(p => counts[p]).map(p => (
          <span key={p} className="sd-count"><PosPill pos={p} />{counts[p]}</span>
        ))
      }
    </div>
  )
}

// Best available vs best fit, shown only when you're actually on the clock.
// The main list is never reordered — this sits beside it.
function OnTheClockPanel({ available, myNeeds, bestFitId }) {
  const bestAvailable = available[0]
  // Computed server-side, weighting VOR by how far each position is from its
  // target. This used to be `available.find(p => p.fills_need)` — the first
  // player in a value-sorted list with a boolean need flag — which in a
  // superflex league returned a QB nearly every pick, because QB keeps a gap
  // until the third one and superflex pricing puts QBs on top.
  const bestFit = available.find(p => p.player_id === bestFitId)
  if (!bestAvailable) return null
  const same = bestFit && bestFit.player_id === bestAvailable.player_id

  return (
    <div className="sd-otc-panel">
      <div className="sd-otc-title">🎯 You're on the clock</div>
      {myNeeds?.ordered?.length > 0 && (
        <div className="sd-otc-needs">
          <span className="sd-counts-label">Still need</span>
          {myNeeds.ordered.slice(0, 4).map(p => (
            <span key={p} className={myNeeds.urgent?.includes(p) ? 'sd-need-urgent' : ''}>
              <PosPill pos={p} />
            </span>
          ))}
        </div>
      )}
      <div className="sd-otc-picks">
        <div className="sd-otc-pick">
          <span className="sd-counts-label">Best available</span>
          <span className="sd-otc-name"><PosPill pos={bestAvailable.position} />{bestAvailable.name}</span>
        </div>
        {same ? (
          <div className="sd-otc-agree">Also your best fit — he's the pick</div>
        ) : bestFit ? (
          <div className="sd-otc-pick">
            <span className="sd-counts-label">Best fit</span>
            <span className="sd-otc-name"><PosPill pos={bestFit.position} />{bestFit.name}</span>
          </div>
        ) : null}
      </div>
    </div>
  )
}

// ── Available players ─────────────────────────────────────────────────────────

function AvailablePlayers({ players, onSelect }) {
  const [pos, setPos] = useState('ALL')
  const [search, setSearch] = useState('')

  const filtered = players.filter(p => {
    if (pos !== 'ALL' && p.position !== pos) return false
    if (search && !p.name.toLowerCase().includes(search.toLowerCase())) return false
    return true
  })

  let prevTier = null

  return (
    <div className="rd-player-list-wrap">
      <GlidePills className="rd-pos-tabs" activeKey={pos} style={{ marginBottom: 8 }} indicatorStyle={pos !== 'ALL' ? { background: (POS_COLORS[pos] || '#8b90b0') + '22', borderColor: (POS_COLORS[pos] || '#8b90b0') + '88' } : undefined}>
        {POSITIONS.map(p => (
          <button
            key={p}
            className={`rd-pos-tab${pos === p ? ' active' : ''}`}
            style={pos === p && p !== 'ALL' ? { background: (POS_COLORS[p] || '#8b90b0') + '22', color: POS_COLORS[p] || '#8b90b0', borderColor: (POS_COLORS[p] || '#8b90b0') + '88' } : {}}
            onClick={() => setPos(p)}
          >{p}</button>
        ))}
      </GlidePills>
      <div className="search-expand" style={{ marginBottom: 8 }}>
        <input
          className="rd-search"
          placeholder="Search player…"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>
      <div className="rd-player-header">
        <span></span>
        <span>Player</span>
        <span className="rd-col-center">Rank</span>
        <span className="rd-col-center">Value</span>
        <span className="rd-col-center">VOR</span>
      </div>
      <div className="rd-player-list">
        {filtered.length === 0 && <div className="rd-empty">No players match</div>}
        {filtered.map((p, i) => {
          const showBreak = p.tier && p.tier !== prevTier && i > 0
          prevTier = p.tier
          return (
            <div key={p.player_id || i}>
              {showBreak && <div className="rd-tier-break">— Tier {p.tier} —</div>}
              <div
                className="yd-player-row sd-row-clickable"
                onClick={() => onSelect?.(p)}
                title={`View ${p.name}`}
              >
                <TierBadge tier={p.tier} />
                <div className="rd-player-info">
                  <PosPill pos={p.position} />
                  <span className="rd-player-name">{p.name}</span>
                  {/* Marks a position you still need. Order is never changed by it. */}
                  {p.fills_need && <span className="sd-fit-dot" title="Fills a need">●</span>}
                  <span className="rd-player-team">{p.nfl_team}</span>
                </div>
                <span className="rd-col-center rd-col-muted">
                  {p.redraft_pos_rank ? `${p.position}${p.redraft_pos_rank}` : '—'}
                </span>
                {/* K and DEF have no trade value, so show last season's points
                    instead of a zero that would read as "worthless". */}
                <span
                  className="rd-col-center"
                  style={p.redraft_value
                    ? { color: '#01d9ac', fontWeight: 700 }
                    : { color: 'var(--text-muted)', fontWeight: 600, fontSize: '0.72rem' }}
                >
                  {p.redraft_value
                    ? p.redraft_value.toLocaleString()
                    : p.last_pts != null ? `${p.last_pts} pts` : 'unranked'}
                </span>
                <span className="rd-col-center" style={{ color: (p.vor || 0) >= 0 ? '#01d9ac' : '#e05c5c', fontWeight: 600 }}>
                  {p.vor != null ? (p.vor >= 0 ? '+' : '') + Math.round(p.vor) : '—'}
                </span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Sidebar ───────────────────────────────────────────────────────────────────

function Sidebar({ data, myRosterId, teams }) {
  const myTeam = teams.find(t => t.roster_id === myRosterId)
  const myPicks = (data.all_picks || []).filter(p => p.roster_id === myRosterId)
  const recentPicks = [...(data.picks || [])].reverse()
  const isMyTurn = data.on_the_clock_roster_id === myRosterId

  return (
    <div className="rd-sidebar">
      <div className={`yd-otc-card${isMyTurn ? ' yd-otc-you' : ''}`}>
        {data.status === 'pre_draft' && <div className="yd-otc-label">Draft hasn't started</div>}
        {data.status === 'complete' && <div className="yd-otc-label">Draft complete</div>}
        {data.status === 'drafting' && (
          <>
            {isMyTurn && <div className="yd-otc-you-banner">🎯 You're on the clock!</div>}
            <div className="yd-otc-label">On the clock</div>
            <div className="yd-otc-team">{data.on_the_clock_name || '—'}</div>
            <div className="yd-otc-pick">Pick {data.picks_made + 1} of {data.total_picks}</div>
            {/* What the team currently picking already has */}
            {data.on_the_clock_roster_id != null && (
              <RosterCounts
                counts={(data.teams || []).find(t => t.roster_id === data.on_the_clock_roster_id)?.counts}
                label="Has"
              />
            )}
          </>
        )}
      </div>

      <div className="yd-sidebar-section">
        <div className="rd-sidebar-title" style={{ marginBottom: 8 }}>
          My Team{myTeam ? ` — ${myTeam.name}` : ''}
        </div>
        {myPicks.length === 0
          ? <div className="rd-empty" style={{ fontSize: '0.75rem' }}>No picks yet</div>
          : myPicks.map((pk, i) => (
            <div key={i} className="yd-my-pick">
              <PosPill pos={pk.position || 'PK'} />
              <span className="yd-my-pick-name">{pk.player_name}</span>
              <span className="yd-my-pick-round">R{pk.round}</span>
            </div>
          ))
        }
      </div>

      <div className="yd-sidebar-section">
        <div className="rd-sidebar-title" style={{ marginBottom: 8 }}>Recent Picks</div>
        {recentPicks.length === 0
          ? <div className="rd-empty" style={{ fontSize: '0.75rem' }}>No picks yet</div>
          : recentPicks.map((pk, i) => (
            <div key={i} className="yd-recent-pick">
              <span className="yd-recent-pick-round">R{pk.round}.{pk.pick_no}</span>
              <PosPill pos={pk.position || 'PK'} />
              <span className="yd-recent-pick-name">{pk.player_name}</span>
              <span className="yd-recent-pick-team">{pk.team_name}</span>
            </div>
          ))
        }
      </div>
    </div>
  )
}

// ── Draft board ───────────────────────────────────────────────────────────────

function DraftBoard({ config, onReset }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [lastPoll, setLastPoll] = useState(null)
  const [detail, setDetail] = useState(null)
  const timerRef = useRef(null)

  const poll = useCallback(async () => {
    try {
      const d = await api.getSleeperDraftState(config.leagueId, config.myRosterId)
      setData(d)
      setError('')
    } catch (e) {
      setError(e.message)
    }
    setLastPoll(new Date())
  }, [config.leagueId])

  useEffect(() => {
    poll()
    timerRef.current = setInterval(poll, POLL_MS)
    return () => clearInterval(timerRef.current)
  }, [poll])

  if (!data && !error) return <div className="rd-loading">Connecting to Sleeper draft…</div>
  if (error && !data) return (
    <div className="rd-error">
      {error}
      <button className="btn btn-secondary btn-sm" style={{ marginTop: 10 }} onClick={poll}>Retry</button>
    </div>
  )

  return (
    <div className="rd-board">
      <div className="rd-board-topbar">
        <div className="rd-board-status">
          {data?.picks_made ?? 0} picks · {data?.available?.length ?? 0} available
          {lastPoll && (
            <span style={{ marginLeft: 8, color: 'var(--text-muted)', fontSize: '0.68rem' }}>
              Updated {lastPoll.toLocaleTimeString()}
            </span>
          )}
          {error && <span style={{ marginLeft: 8, color: 'var(--danger)', fontSize: '0.72rem' }}>{error}</span>}
        </div>
        <button className="btn btn-secondary btn-sm" onClick={onReset}>Change League</button>
      </div>
      {detail && (
        <PlayerDetailModal
          player={{ ...detail, name: detail.name, nfl_team: detail.nfl_team }}
          stats={[
            ['Value', detail.redraft_value ? detail.redraft_value.toLocaleString() : 'unranked'],
            ['Pos rank', detail.redraft_pos_rank ? `${detail.position}${detail.redraft_pos_rank}` : '—'],
            ['Tier', detail.tier ? `T${detail.tier}` : '—'],
            ['VOR', detail.vor != null ? (detail.vor > 0 ? `+${detail.vor}` : `${detail.vor}`) : '—'],
          ]}
          seasons={data?.seasons}
          ppr={data?.league_settings?.ppr ?? 1}
          note={Object.keys(data?.return_rates || {}).length
            ? 'Points include return yardage at your league\u2019s rate. Sleeper rarely projects return yards, so expect this to move last season more than the projection.'
            : null}
          onClose={() => setDetail(null)}
        />
      )}

      <PickStrip upcoming={data?.upcoming} myRosterId={config.myRosterId} />

      {data?.on_the_clock_roster_id === config.myRosterId && (
        <OnTheClockPanel
          available={data?.available ?? []}
          myNeeds={data?.my_needs}
          bestFitId={data?.best_fit_id}
        />
      )}

      <div className="rd-board-body">
        <AvailablePlayers players={data?.available ?? []} onSelect={setDetail} />
        <Sidebar data={data ?? {}} myRosterId={config.myRosterId} teams={data?.teams ?? []} />
      </div>
    </div>
  )
}

// ── Page root ─────────────────────────────────────────────────────────────────

export default function SleeperDraftRoom() {
  const [config, setConfig] = useState(() => {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null') } catch { return null }
  })

  function handleStart(cfg) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg))
    setConfig(cfg)
  }

  function handleReset() {
    localStorage.removeItem(STORAGE_KEY)
    setConfig(null)
  }

  return (
    <div className="yd-page">
      <div className="rd-topbar">
        <div className="rd-topbar-title">Sleeper Draft Assistant</div>
        {config && <button className="btn btn-secondary btn-sm" onClick={handleReset}>Change League</button>}
      </div>
      {config
        ? <DraftBoard config={config} onReset={handleReset} />
        : <SetupForm onStart={handleStart} />
      }
    </div>
  )
}
