import { useEffect, useState } from 'react'

// A button that turns into its own progress bar while the work it started runs.
//
// The backend can't report progress, so the bar follows elapsed time on an
// easing curve that never reaches the end on its own: about half way at a
// third of `expectedMs`, ~90% by the long tail, and it only fills completely
// when the caller says the work is done. Elapsed seconds are shown alongside
// so a 40-second search reads as "still working", not "stuck".
export default function ProgressButton({
  loading,
  onClick,
  children,
  loadingLabel = 'Searching…',
  expectedMs = 30000,
  className = '',
}) {
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    if (!loading) { setElapsed(0); return }
    const start = performance.now()
    const id = setInterval(() => setElapsed(performance.now() - start), 250)
    return () => clearInterval(id)
  }, [loading])

  const pct = loading
    ? Math.min(95, 4 + (1 - Math.exp(-elapsed / (expectedMs * 0.55))) * 96)
    : 0
  const secs = Math.floor(elapsed / 1000)

  return (
    <button
      type="button"
      className={`progress-btn${loading ? ' is-loading' : ''}${className ? ` ${className}` : ''}`}
      onClick={loading ? undefined : onClick}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
    >
      <span className="progress-btn-fill" style={{ transform: `scaleX(${pct / 100})` }} aria-hidden="true" />
      <span className="progress-btn-label">{children}</span>
      <span
        className="progress-btn-status"
        role={loading ? 'progressbar' : undefined}
        aria-valuemin={loading ? 0 : undefined}
        aria-valuemax={loading ? 100 : undefined}
        aria-valuenow={loading ? Math.round(pct) : undefined}
        aria-hidden={!loading}
      >
        {loadingLabel}{secs > 0 ? ` ${secs}s` : ''}
      </span>
    </button>
  )
}
