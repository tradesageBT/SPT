import { useEffect, useState, useMemo } from 'react'
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import TeamCard from '../components/TeamCard'
import TradeFeed from '../components/TradeFeed'
import TradeLeaderboard from '../components/TradeLeaderboard'
import NeedsMap from '../components/NeedsMap'
import PlayerFinder from '../components/PlayerFinder'
import SinceLastVisit from '../components/SinceLastVisit'
import { compareToLastVisit } from '../utils/leagueSnapshot'
import LoadingSpinner from '../components/LoadingSpinner'
import { saveRecentLeague } from '../utils/recentLeagues'

export default function LeagueDashboard() {
  const { leagueId } = useParams()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState(null)
  const [searchParams] = useSearchParams()
  // ?view=needs (etc.) opens a tab directly, so the needs map can be linked.
  const [rankMode, setRankMode] = useState(() => {
    const v = searchParams.get('view')
    return ['dynasty', 'season', 'needs', 'trades', 'leaderboard'].includes(v) ? v : 'dynasty'
  }) // 'dynasty' | 'season' | 'needs' | 'trades' | 'leaderboard'
  const [trades, setTrades] = useState(null)
  const [tradesLoading, setTradesLoading] = useState(false)
  const [tradesError, setTradesError] = useState(null)
  const [diff, setDiff] = useState(null)
  const [diffHidden, setDiffHidden] = useState(false)

  useEffect(() => {
    setLoading(true)
    setError(null)
    api.getLeague(leagueId)
      .then((d) => {
        setData(d)
        saveRecentLeague({ id: leagueId, name: d.league_name, season: d.season })
      })
      .catch(async () => {
        // League not in DB — auto-sync then reload
        try {
          setSyncing(true)
          await api.syncLeague(leagueId)
          const d = await api.getLeague(leagueId)
          setData(d)
          saveRecentLeague({ id: leagueId, name: d.league_name, season: d.season })
        } catch (e2) {
          if (e2 instanceof DOMException) {
            setError('Could not reach the server — check your connection and retry.')
          } else {
            const msg = e2?.message || String(e2)
            setError(msg.includes('404') || msg.toLowerCase().includes('not found')
              ? `League ${leagueId} not found. Check the ID and try again.`
              : `Failed to load league: ${msg}`)
          }
        } finally {
          setSyncing(false)
        }
      })
      .finally(() => setLoading(false))
  }, [leagueId])

  useEffect(() => {
    if ((rankMode !== 'trades' && rankMode !== 'leaderboard') || trades !== null || tradesLoading) return
    setTradesLoading(true)
    setTradesError(null)
    api.getRecentTrades(leagueId)
      .then(setTrades)
      .catch((e) => setTradesError(e.message))
      .finally(() => setTradesLoading(false))
  }, [rankMode, leagueId, trades, tradesLoading])

  async function handleSync() {
    setSyncing(true)
    try {
      await api.syncLeague(leagueId)
      const fresh = await api.getLeague(leagueId)
      setData(fresh)
      setTrades(null) // invalidate trade cache so next view re-fetches
    } catch (e) {
      setError(`Sync failed: ${e?.message || e}`)
    } finally {
      setSyncing(false)
    }
  }

  // Compare with the values saved on the last visit (once per loaded league).
  useEffect(() => {
    if (data?.teams?.length) setDiff(compareToLastVisit(leagueId, data.teams))
  }, [data, leagueId])

  const hasSeasonData = (data?.teams ?? []).some((t) => (t.wins || 0) + (t.losses || 0) > 0)
  const maxValue = data ? Math.max(...data.teams.map((t) => t.total_value || 0), 1) : 1

  const rankedTeams = useMemo(() => {
    if (!data) return []
    if (rankMode === 'season') {
      if (hasSeasonData) {
        return [...data.teams].sort((a, b) => {
          const netA = (a.wins || 0) - (a.losses || 0)
          const netB = (b.wins || 0) - (b.losses || 0)
          if (netB !== netA) return netB - netA
          return (b.fpts || 0) - (a.fpts || 0)
        })
      } else {
        return [...data.teams].sort((a, b) => (b.redraft_starter_value || 0) - (a.redraft_starter_value || 0))
      }
    }
    return data.teams
  }, [data, rankMode, hasSeasonData])

  if (loading) return <LoadingSpinner message={syncing ? 'Syncing league data…' : 'Fetching league data…'} />
  if (error) return (
    <div className="error-state">
      <p>❌ {error}</p>
      <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
        <button className="btn btn-accent" onClick={() => { setError(null); setLoading(true); handleSync() }}>
          ↻ Retry
        </button>
        <button className="btn btn-secondary" onClick={() => navigate('/')}>← Back</button>
      </div>
    </div>
  )
  if (!data) return null

  return (
    <div className="dashboard">
      <div className="dashboard-header">
        <div>
          <h1 className="page-title">{data.league_name}</h1>
          <div className="league-meta">
            <span className="page-sub">{data.season} Season · {data.teams.length} Teams</span>
            <div className="scoring-badges">
              {data.superflex && <span className="scoring-badge">Superflex</span>}
              {data.ppr === 1 && <span className="scoring-badge">Full PPR</span>}
              {data.ppr === 0.5 && <span className="scoring-badge">Half PPR</span>}
              {data.ppr === 0 && <span className="scoring-badge">Standard</span>}
              {data.tep > 0 && <span className="scoring-badge">TEP +{data.tep}</span>}
            </div>
          </div>
        </div>
        <div className="dashboard-actions">
          <Link to={`/league/${leagueId}/draft`} className="btn btn-secondary">
            Draft Room
          </Link>
          <Link to={`/league/${leagueId}/lineup`} className="btn btn-secondary btn-sm hide-with-tabbar">
            Lineup Optimizer
          </Link>
          <Link to={`/league/${leagueId}/waivers`} className="btn btn-secondary btn-sm hide-with-tabbar">
            Waiver Wire
          </Link>
          <Link to={`/league/${leagueId}/trades`} className="btn btn-secondary hide-with-tabbar">
            Trade Ideas
          </Link>
          <Link to={`/league/${leagueId}/evaluate`} className="btn btn-accent hide-with-tabbar">
            Evaluate Trade
          </Link>
          <button
            className="btn btn-secondary"
            onClick={handleSync}
            disabled={syncing}
          >
            {syncing ? 'Syncing…' : '↻ Refresh'}
          </button>
        </div>
      </div>

      <PlayerFinder leagueId={leagueId} teams={data.teams} />

      {!diffHidden && <SinceLastVisit diff={diff} teams={data.teams} onDismiss={() => setDiffHidden(true)} />}

      <div className="rank-mode-toggle">
          <button
            className={`rank-mode-btn${rankMode === 'dynasty' ? ' active' : ''}`}
            onClick={() => setRankMode('dynasty')}
          >
            Dynasty Rankings
          </button>
          <button
            className={`rank-mode-btn${rankMode === 'season' ? ' active' : ''}`}
            onClick={() => setRankMode('season')}
          >
            {data.season} Standings
          </button>
          <button
            className={`rank-mode-btn${rankMode === 'needs' ? ' active' : ''}`}
            onClick={() => setRankMode('needs')}
          >
            Needs Map
          </button>
          <button
            className={`rank-mode-btn${rankMode === 'trades' ? ' active' : ''}`}
            onClick={() => setRankMode('trades')}
          >
            Trade Feed
          </button>
          <button
            className={`rank-mode-btn${rankMode === 'leaderboard' ? ' active' : ''}`}
            onClick={() => setRankMode('leaderboard')}
          >
            Trade Ranks
          </button>
        </div>

      {rankMode === 'needs' ? (
        <NeedsMap teams={data.teams} leagueId={leagueId} />
      ) : rankMode === 'trades' ? (
        <TradeFeed
          trades={trades}
          loading={tradesLoading}
          error={tradesError}
          teams={data.teams}
        />
      ) : rankMode === 'leaderboard' ? (
        <TradeLeaderboard
          trades={trades}
          loading={tradesLoading}
          error={tradesError}
          teams={data.teams}
        />
      ) : (
        <div className="team-list">
          {rankedTeams.map((team, idx) => (
            <TeamCard
              key={team.roster_id}
              team={team}
              rank={idx + 1}
              maxValue={maxValue}
              leagueId={leagueId}
              rankMode={rankMode}
              hasSeasonData={hasSeasonData}
              valueDelta={rankMode === 'dynasty' ? diff?.teamDelta?.[team.roster_id] : undefined}
            />
          ))}
        </div>
      )}
    </div>
  )
}
