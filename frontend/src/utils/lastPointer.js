// Remembers where the last tap or click landed, so a popup can grow out of the
// row that opened it without every caller having to pass coordinates along.
// Capture phase: recorded before any onClick runs, including ones that
// stopPropagation.
let last = null

if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    last = { x: e.clientX, y: e.clientY, t: Date.now() }
  }, { capture: true, passive: true })
}

/** The last pointer position, or null if it's older than `maxAgeMs`. */
export function recentPointer(maxAgeMs = 1500) {
  return last && Date.now() - last.t <= maxAgeMs ? last : null
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}
