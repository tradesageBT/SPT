import { Link, useLocation } from 'react-router-dom'
import GlidePills from './GlidePills'

// Phone-only bottom tab bar for league pages, so the main league tools are
// one thumb tap away instead of in a wrapped row of buttons at the top.
const I = {
  league: <path d="M4 20V10m6 10V4m6 16v-7m4 7H2" />,
  trades: <><path d="M4 8h13l-3-3" /><path d="M20 16H7l3 3" /></>,
  evaluate: <><path d="M12 3v18M5 7h14" /><path d="M5 7l-3 6a3 3 0 0 0 6 0L5 7zM19 7l-3 6a3 3 0 0 0 6 0l-3-6z" /></>,
  lineup: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
  waivers: <><circle cx="12" cy="12" r="8" /><path d="M12 8v8M8 12h8" /></>,
}

function Icon({ name }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {I[name]}
    </svg>
  )
}

export function leagueTabs(pathname) {
  const m = pathname.match(/^\/(league|redraft)\/([^/]+)(?:\/([^/]+))?/)
  if (!m) return null
  const [, kind, id, sub] = m
  if (sub === 'draft') return null // the draft room needs the whole screen
  const base = `/${kind}/${id}`
  const tabs = [
    { key: 'league', label: 'League', to: base },
    { key: 'trades', label: 'Trades', to: `${base}/trades` },
    ...(kind === 'league' ? [{ key: 'evaluate', label: 'Evaluate', to: `${base}/evaluate` }] : []),
    { key: 'lineup', label: 'Lineup', to: `${base}/lineup` },
    { key: 'waivers', label: 'Waivers', to: `${base}/waivers` },
  ]
  const active = !sub || sub === 'team' ? 'league' : tabs.find((t) => t.key === sub)?.key ?? null
  return { tabs, active }
}

export default function LeagueTabBar() {
  const { pathname, search } = useLocation()
  const nav = leagueTabs(pathname)
  if (!nav) return null
  // Keep the chosen team when moving between Lineup and Waivers.
  const rid = new URLSearchParams(search).get('roster_id')
  const carry = (key) => (rid && (key === 'lineup' || key === 'waivers' || key === 'trades') ? `?roster_id=${rid}` : '')
  return (
    <nav className="league-tabbar" aria-label="League">
      <GlidePills className="league-tabbar-row" activeKey={nav.active}>
        {nav.tabs.map((t) => (
          <Link
            key={t.key}
            to={t.to + carry(t.key)}
            className={`league-tab${nav.active === t.key ? ' active' : ''}`}
            aria-current={nav.active === t.key ? 'page' : undefined}
          >
            <Icon name={t.key} />
            <span>{t.label}</span>
          </Link>
        ))}
      </GlidePills>
    </nav>
  )
}
