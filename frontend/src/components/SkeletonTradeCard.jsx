import { Fragment } from 'react'

// Placeholder shaped exactly like a TradeCard, so when the real cards land
// they take over the same footprint instead of popping in under a spinner.
// The chip counts vary card to card so the list doesn't read as a stamp.
const WIDTHS = ['62%', '48%', '71%', '55%', '66%', '44%']

function SkeletonSide({ chips, seed }) {
  return (
    <div className="trade-side">
      <div className="trade-side-header">
        <span className="sk sk-line" style={{ width: WIDTHS[seed % 6], maxWidth: 140 }} />
        <span className="sk sk-pill sk-pill-sm" />
      </div>
      <div className="trade-gives-label">gives</div>
      <div className="trade-players">
        {Array.from({ length: chips }, (_, k) => (
          <div key={k} className="player-chip sk-chip-row">
            <span className="sk sk-chip" />
            <span className="sk sk-line" style={{ width: WIDTHS[(seed + k + 2) % 6] }} />
          </div>
        ))}
      </div>
      <div className="trade-total">
        <span className="sk sk-line" style={{ width: '38%' }} />
      </div>
    </div>
  )
}

export function SkeletonTradeCard({ index = 0 }) {
  return (
    <div className="trade-card skeleton-card" aria-hidden="true">
      <div className="trade-header">
        <span className="sk sk-line" style={{ width: WIDTHS[index % 6] }} />
        <span className="sk sk-pill" />
      </div>
      <div className="trade-sides">
        {[0, 1].map((s) => (
          <Fragment key={s}>
            {s === 1 && <div className="trade-arrow">⇄</div>}
            <SkeletonSide chips={(index + s) % 3 === 0 ? 2 : 1} seed={index * 2 + s} />
          </Fragment>
        ))}
      </div>
      <div className="trade-footer">
        <span className="sk sk-line" style={{ width: 120 }} />
      </div>
    </div>
  )
}

/** A short stack of skeleton cards with a screen-reader status line. */
export default function SkeletonTradeList({ count = 4, label = 'Generating trade ideas…' }) {
  return (
    <div className="trades-list skeleton-list" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <p className="skeleton-caption">{label}</p>
      {Array.from({ length: count }, (_, i) => <SkeletonTradeCard key={i} index={i} />)}
    </div>
  )
}
