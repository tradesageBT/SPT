// Draws a trade as a share-ready PNG (for group chats) on a canvas.
// trade: { sides: [{ team, label, assets: [{ name, position, fc_value }] }] x2,
//          verdict, verdictTone: 'good'|'warn'|'bad', delta, note }
const POS_COLOR = { QB: '#e05c5c', RB: '#5cb8e0', WR: '#01d9ac', TE: '#e0a45c', PK: '#8b90b0' }
const C = { bg: '#1a1d2e', card: '#242738', row: '#2e3148', border: '#363a54', text: '#e4e6f0', muted: '#8b90b0', accent: '#01d9ac', warn: '#e0a45c', bad: '#e05c5c', pass: '#e0a45c', trash: '#666c8a' }
const FONT = "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
const fmt = (n) => (n ?? 0).toLocaleString()

function fit(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text
  let t = text
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1)
  return t + '…'
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

export function drawTrade(trade, { scale = 2, site = '' } = {}) {
  const W = 600, PAD = 24, COLW = (W - PAD * 2 - 40) / 2, ROWH = 38
  const rows = Math.max(...trade.sides.map((s) => s.assets.length), 1)
  const H = 112 + 50 + rows * (ROWH + 6) + 48 + (trade.note ? 26 : 0) + 40
  const canvas = document.createElement('canvas')
  canvas.width = W * scale
  canvas.height = H * scale
  const ctx = canvas.getContext('2d')
  ctx.scale(scale, scale)
  ctx.textBaseline = 'middle'

  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, W, H)

  // Logo
  let x = PAD
  ctx.font = `800 22px ${FONT}`
  for (const [word, col] of [['SMASH', C.accent], ['PASS', C.pass], ['TRASH', C.trash]]) {
    ctx.fillStyle = col
    ctx.fillText(word, x, 40)
    x += ctx.measureText(word).width + 7
  }
  ctx.font = `600 13px ${FONT}`
  ctx.fillStyle = C.muted
  ctx.textAlign = 'right'
  ctx.fillText(trade.title || 'Trade', W - PAD, 40)
  ctx.textAlign = 'left'

  // Verdict pill
  const tone = { good: C.accent, warn: C.warn, bad: C.bad }[trade.verdictTone] || C.muted
  ctx.font = `700 15px ${FONT}`
  const vText = trade.verdict
  const vw = ctx.measureText(vText).width + 28
  rr(ctx, PAD, 66, vw, 30, 15)
  ctx.fillStyle = tone + '26'
  ctx.fill()
  ctx.fillStyle = tone
  ctx.fillText(vText, PAD + 14, 81)
  if (trade.delta != null) {
    ctx.font = `600 13px ${FONT}`
    ctx.fillStyle = C.muted
    ctx.fillText(`Value gap ${fmt(trade.delta)}`, PAD + vw + 12, 81)
  }

  // Sides
  const top = 112
  trade.sides.forEach((side, i) => {
    const sx = PAD + i * (COLW + 40)
    ctx.font = `700 16px ${FONT}`
    ctx.fillStyle = C.text
    ctx.fillText(fit(ctx, side.team, COLW), sx, top + 12)
    ctx.font = `600 11px ${FONT}`
    ctx.fillStyle = C.muted
    ctx.fillText((side.label || 'GIVES').toUpperCase(), sx, top + 34)
    side.assets.forEach((a, j) => {
      const y = top + 50 + j * (ROWH + 6)
      rr(ctx, sx, y, COLW, ROWH, 8)
      ctx.fillStyle = C.row
      ctx.fill()
      const pc = POS_COLOR[a.position] || C.muted
      rr(ctx, sx + 8, y + 10, 30, 18, 4)
      ctx.fillStyle = pc
      ctx.fill()
      ctx.font = `800 10px ${FONT}`
      ctx.fillStyle = '#0d1018'
      ctx.textAlign = 'center'
      ctx.fillText(a.position || '?', sx + 23, y + 19.5)
      ctx.textAlign = 'right'
      ctx.font = `700 13px ${FONT}`
      ctx.fillStyle = C.text
      const val = fmt(a.fc_value)
      ctx.fillText(val, sx + COLW - 10, y + ROWH / 2)
      const vwid = ctx.measureText(val).width
      ctx.textAlign = 'left'
      ctx.font = `600 14px ${FONT}`
      ctx.fillText(fit(ctx, a.name, COLW - 58 - vwid - 8), sx + 46, y + ROWH / 2)
    })
    const ty = top + 50 + rows * (ROWH + 6) + 10
    ctx.font = `600 12px ${FONT}`
    ctx.fillStyle = C.muted
    ctx.fillText('Total', sx, ty + 8)
    ctx.textAlign = 'right'
    ctx.font = `800 16px ${FONT}`
    ctx.fillStyle = C.text
    ctx.fillText(fmt(side.assets.reduce((s, a) => s + (a.fc_value || 0), 0)), sx + COLW, ty + 8)
    ctx.textAlign = 'left'
  })

  // Swap arrows between the columns
  ctx.font = `700 22px ${FONT}`
  ctx.fillStyle = C.accent
  ctx.textAlign = 'center'
  ctx.fillText('⇄', W / 2, top + 50 + (rows * (ROWH + 6)) / 2)
  ctx.textAlign = 'left'

  let fy = top + 50 + rows * (ROWH + 6) + 48
  if (trade.note) {
    ctx.font = `500 13px ${FONT}`
    ctx.fillStyle = C.text
    ctx.fillText(fit(ctx, trade.note, W - PAD * 2), PAD, fy)
    fy += 26
  }
  ctx.strokeStyle = C.border
  ctx.beginPath()
  ctx.moveTo(PAD, fy)
  ctx.lineTo(W - PAD, fy)
  ctx.stroke()
  ctx.font = `500 12px ${FONT}`
  ctx.fillStyle = C.muted
  ctx.fillText('Values: FantasyCalc', PAD, fy + 20)
  if (site) {
    ctx.textAlign = 'right'
    ctx.fillText(site, W - PAD, fy + 20)
    ctx.textAlign = 'left'
  }
  return canvas
}

export function canvasToBlob(canvas) {
  return new Promise((res) => canvas.toBlob((b) => res(b), 'image/png'))
}

// Turn a TradeCard-style trade (a_gives/b_gives) into the drawing shape.
export function fromIdea(t, isRedraft = false) {
  const sum = (xs) => xs.reduce((s, a) => s + (a.fc_value || 0), 0)
  const delta = t.value_delta ?? Math.abs(sum(t.a_gives) - sum(t.b_gives))
  const bothUp = t.lineup_delta_a > 0 && t.lineup_delta_b > 0
  return {
    title: isRedraft ? 'Redraft trade idea' : 'Dynasty trade idea',
    verdict: bothUp ? 'Win-Win' : delta < 200 ? 'Fair' : delta < 500 ? 'Close' : 'Lopsided',
    verdictTone: bothUp || delta < 200 ? 'good' : delta < 500 ? 'warn' : 'bad',
    delta,
    note: t.reason || '',
    sides: [
      { team: t.team_a.display_name, assets: t.a_gives },
      { team: t.team_b.display_name, assets: t.b_gives },
    ],
  }
}
