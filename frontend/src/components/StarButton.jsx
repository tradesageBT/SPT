import { useState } from 'react'

// ☆ / ★ toggle for the trade targets list. Stops the click so it can sit
// inside clickable rows.
export default function StarButton({ on, onToggle, name }) {
  const [pop, setPop] = useState(0)
  return (
    <button
      type="button"
      className={`star-btn${on ? ' on' : ''}`}
      data-pop={pop % 2}
      aria-pressed={!!on}
      aria-label={on ? `Remove ${name} from targets` : `Add ${name} to targets`}
      title={on ? 'Remove from targets' : 'Add to targets'}
      onClick={(e) => { e.stopPropagation(); setPop((n) => n + 1); onToggle() }}
    >
      {on ? '★' : '☆'}
    </button>
  )
}
