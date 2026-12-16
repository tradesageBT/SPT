// Dynasty age curves: when a player at each position usually stops gaining
// value (sell window) and when it tends to fall off fast (past peak).
// Rough, well-known rules of thumb, not a model.
const CURVE = {
  RB: { rising: 23, sell: 26, past: 28 },
  WR: { rising: 24, sell: 28, past: 30 },
  TE: { rising: 25, sell: 29, past: 31 },
  QB: { rising: 25, sell: 32, past: 35 },
}

// Below this value a player isn't worth chasing a sale for.
const MIN_VALUE = 1500

export function ageWindow(p) {
  const c = CURVE[p?.position]
  const age = Number(p?.age)
  if (!c || !age) return null
  const value = p.fc_value || 0
  if (age >= c.past) return value >= MIN_VALUE ? { key: 'past', label: 'Past peak', tip: `${p.position}s usually lose value fast from ${c.past}` } : null
  if (age >= c.sell) return value >= MIN_VALUE ? { key: 'sell', label: 'Sell window', tip: `${p.position}s usually top out around ${c.sell}–${c.past - 1}` } : null
  if (age <= c.rising) return { key: 'rising', label: 'Rising', tip: `Young ${p.position}s usually gain value` }
  return null
}

export function AgeBadge({ player }) {
  const w = ageWindow(player)
  if (!w) return null
  return <span className={`age-badge age-${w.key}`} title={w.tip}>{w.label}</span>
}
