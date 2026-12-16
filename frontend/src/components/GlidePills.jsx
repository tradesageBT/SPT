import { useLayoutEffect, useRef, useState } from 'react'

// Wraps a row of tab/pill buttons and draws one shared highlight behind the
// `.active` child that glides to whichever button becomes active. The buttons
// themselves don't change: keep toggling `active` on them as before.
//
// - `activeKey`  anything that changes when the active tab changes
// - `squash`     stretch the highlight along its path (a weightier feel, for
//                two-option toggles)
// - `indicatorStyle` colors for the highlight, e.g. a position's color
export default function GlidePills({
  className = '',
  activeKey,
  squash = false,
  indicatorStyle,
  children,
  style,
}) {
  const ref = useRef(null)
  const [box, setBox] = useState(null)
  const [ready, setReady] = useState(false)
  const [moves, setMoves] = useState(0)
  const lastKey = useRef(activeKey)

  // Measure after every render: labels like "Queue (3)" change width without
  // the active key changing. setBox bails out when nothing moved.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const a = el.querySelector(':scope > .active')
    const next = a
      ? { x: a.offsetLeft, y: a.offsetTop, w: a.offsetWidth, h: a.offsetHeight, r: getComputedStyle(a).borderRadius }
      : null
    setBox((prev) => (
      prev && next && prev.x === next.x && prev.y === next.y && prev.w === next.w && prev.h === next.h && prev.r === next.r
        ? prev
        : next
    ))
  })

  useLayoutEffect(() => {
    if (lastKey.current !== activeKey) {
      lastKey.current = activeKey
      setMoves((m) => m + 1)
    }
  }, [activeKey])

  // Re-measure when the row reflows (window resize, wrapping).
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      const a = el.querySelector(':scope > .active')
      setBox(a ? { x: a.offsetLeft, y: a.offsetTop, w: a.offsetWidth, h: a.offsetHeight, r: getComputedStyle(a).borderRadius } : null)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Turn transitions on only after the first placement, so the highlight
  // doesn't slide in from the corner on page load.
  useLayoutEffect(() => {
    if (box && !ready) {
      const id = requestAnimationFrame(() => setReady(true))
      return () => cancelAnimationFrame(id)
    }
  }, [box, ready])

  return (
    <div
      ref={ref}
      className={`${className} glide-pills${squash ? ' glide-squash' : ''}`}
      style={style}
    >
      <span
        aria-hidden="true"
        className={`glide-indicator${ready ? ' is-ready' : ''}${box ? '' : ' is-hidden'}`}
        data-move={moves > 0 ? moves % 2 : undefined}
        style={box ? {
          width: box.w,
          height: box.h,
          transform: `translate(${box.x}px, ${box.y}px)`,
          borderRadius: box.r,
          ...indicatorStyle,
        } : indicatorStyle}
      />
      {children}
    </div>
  )
}
