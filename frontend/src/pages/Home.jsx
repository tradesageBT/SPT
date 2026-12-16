import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { getRecentLeagues } from '../utils/recentLeagues'
import GlidePills from '../components/GlidePills'

const LEAGUE_MODES = [
  ['dynasty', 'Dynasty', 'league'],
  ['redraft', 'Redraft', 'redraft'],
]

export default function Home() {
  const [leagueId, setLeagueId] = useState('')
  const [mode, setMode] = useState('dynasty')
  const navigate = useNavigate()
  const recents = getRecentLeagues()

  const basePath = LEAGUE_MODES.find(([m]) => m === mode)[2]

  function handleSubmit(e) {
    e.preventDefault()
    const id = leagueId.trim()
    if (id) navigate(`/${basePath}/${id}`)
  }

  return (
    <div className="home-container">
      {/* ── League lookup (dynasty or redraft) ── */}
      <div className="home-hero">
        <h1 className="home-title">
          {mode === 'redraft' ? 'Redraft analysis.' : 'Dynasty analysis.'}<br />
          <span className="accent">Your league. Your trades.</span>
        </h1>
        <p className="home-sub">
          Connect your Sleeper league to rank every roster, surface hidden trade
          opportunities, and evaluate any deal — powered by live FantasyCalc
          values. Dynasty adds pick valuation and contention windows; redraft
          ranks purely on this season's roster.
        </p>

        <GlidePills className="rt-mode-toggle" activeKey={mode} squash style={{ marginBottom: 12 }}>
          {LEAGUE_MODES.map(([m, label]) => (
            <button
              key={m}
              type="button"
              className={`rt-mode-btn${mode === m ? ' active' : ''}`}
              onClick={() => setMode(m)}
            >{label}</button>
          ))}
        </GlidePills>

        <form className="league-form" onSubmit={handleSubmit}>
          <input
            className="league-input"
            type="text"
            placeholder="Sleeper league ID (e.g. 1048199388)"
            value={leagueId}
            onChange={(e) => setLeagueId(e.target.value)}
            autoFocus
          />
          <button className="btn btn-primary" type="submit">
            Analyze League →
          </button>
        </form>

        <p className="home-hint">
          Find your league ID in the Sleeper app: League → Settings → League ID
        </p>

        {recents.length > 0 && (
          <div className="recent-leagues">
            <p className="recent-label">Recent leagues</p>
            <div className="recent-list">
              {recents.map((l) => (
                <button
                  key={l.id}
                  className="recent-league-btn"
                  onClick={() => navigate(`/${(l.mode || 'dynasty') === 'redraft' ? 'redraft' : 'league'}/${l.id}`)}
                >
                  <span className="recent-league-name">{l.name || l.id}</span>
                  {(l.mode || 'dynasty') === 'redraft' && <span className="badge">Redraft</span>}
                  {l.season && <span className="recent-league-season">{l.season}</span>}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ── Tool cards ── */}
      <div className="home-tool-cards">
        <Link to="/my-leagues" className="home-tool-card">
          <div className="home-tool-icon">📋</div>
          <div className="home-tool-name">My Leagues</div>
          <div className="home-tool-desc">Every league you're in, with what you're leaving on the bench this week. Just your Sleeper username — no password.</div>
          <div className="home-tool-cta">Open →</div>
        </Link>
        <Link to="/draft-assistant" className="home-tool-card">
          <div className="home-tool-icon">🎯</div>
          <div className="home-tool-name">Draft Assistant</div>
          <div className="home-tool-desc">Live draft board for Sleeper and Yahoo — snake and auction. Real-time picks, tier breaks, and VOR.</div>
          <div className="home-tool-cta">Open →</div>
        </Link>
        <Link to="/redraft-trades" className="home-tool-card">
          <div className="home-tool-icon">⚖️</div>
          <div className="home-tool-name">Trade Evaluator</div>
          <div className="home-tool-desc">Build any trade and get instant value analysis in redraft or dynasty mode.</div>
          <div className="home-tool-cta">Open →</div>
        </Link>
      </div>

      {/* ── Dynasty features ── */}
      <div className="home-features">
        <div className="home-features-heading">What you get</div>
        <div className="feature-grid">
          <div className="feature-card">
            <div className="feature-icon">🏅</div>
            <h3>Full League Rankings</h3>
            <p>
              Every roster ranked by dynasty value with a contention window label —
              Championship Window, Ascending, Full Rebuild, and more.
            </p>
          </div>
          <div className="feature-card">
            <div className="spt-badges" style={{ marginBottom: '10px' }}>
              <span className="badge badge-smash">SMASH</span>
              <span className="badge badge-pass">PASS</span>
              <span className="badge badge-trash">TRASH</span>
            </div>
            <h3>Player Tiers Per Roster</h3>
            <p>
              Every team's players split into untouchables, tradeable pieces, and cut
              candidates. Know exactly who's available before you make an offer.
            </p>
          </div>
          <div className="feature-card">
            <div className="feature-icon">📊</div>
            <h3>Positional League Ranks</h3>
            <p>
              See every team's league rank at each position — <em>#3 of 12 at WR,
              #9 at QB</em>. Instantly spot who needs what and who has surplus to deal.
            </p>
          </div>
          <div className="feature-card">
            <div className="feature-icon">💡</div>
            <h3>Auto Trade Ideas</h3>
            <p>
              Value-balanced trades matched to positional needs across every team
              pairing. Filters for Win-Win deals, position, and lineup impact.
            </p>
          </div>
          <div className="feature-card">
            <div className="feature-icon">⚖️</div>
            <h3>Manual Trade Evaluator</h3>
            <p>
              Build any trade by searching players by name — their team auto-populates.
              Instant asset value, lineup delta, age shift, and contention window fit.
            </p>
          </div>
          <div className="feature-card">
            <div className="feature-icon">🔗</div>
            <h3>Picks, History & Acquisition</h3>
            <p>
              Every future pick with projected slot and full trade chain. Every player
              tagged as drafted, traded, or claimed.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
