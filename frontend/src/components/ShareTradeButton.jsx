import { useEffect, useRef, useState } from 'react'
import { drawTrade, canvasToBlob } from '../utils/tradeImage'

// "Share" opens a preview of the trade as an image, then shares it through
// the phone's share sheet, copies it, or downloads it.
export default function ShareTradeButton({ build, className = '', label = 'Share' }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={`share-trade-btn ${className}`} onClick={() => setOpen(true)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3v12M7 8l5-5 5 5" /><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
        </svg>
        {label}
      </button>
      {open && <ShareSheet build={build} onClose={() => setOpen(false)} />}
    </>
  )
}

function ShareSheet({ build, onClose }) {
  const [url, setUrl] = useState(null)
  const [blob, setBlob] = useState(null)
  const [msg, setMsg] = useState('')
  const buildRef = useRef(build)

  useEffect(() => {
    let gone = false
    const canvas = drawTrade(buildRef.current(), { site: window.location.host })
    canvasToBlob(canvas).then((b) => {
      if (gone || !b) return
      setBlob(b)
      setUrl(URL.createObjectURL(b))
    })
    return () => { gone = true }
  }, [])

  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const file = blob && new File([blob], 'spt-trade.png', { type: 'image/png' })
  const canShare = !!(file && navigator.canShare && navigator.canShare({ files: [file] }))
  const canCopy = !!(blob && navigator.clipboard && window.ClipboardItem)

  async function share() {
    try { await navigator.share({ files: [file], title: 'Trade from Smash Pass Trash' }) } catch { /* closed the sheet */ }
  }
  async function copy() {
    try {
      await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })])
      setMsg('Copied. Paste it into your group chat.')
    } catch { setMsg("Couldn't copy here. Use Download instead.") }
  }

  return (
    <div className="modal-backdrop origin-modal" onClick={onClose}>
      <div className="modal-sheet share-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Share trade">
        <div className="modal-header">
          <div className="modal-title">Share this trade</div>
          <button className="modal-close" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="share-sheet-body">
          {url ? <img className="share-sheet-img" src={url} alt="Trade summary image" /> : <div className="share-sheet-img sk" />}
          <div className="share-sheet-actions">
            {canShare && <button className="btn btn-accent btn-sm" onClick={share}>Share…</button>}
            {canCopy && <button className={`btn btn-sm ${canShare ? 'btn-secondary' : 'btn-accent'}`} onClick={copy}>Copy image</button>}
            {url && <a className="btn btn-secondary btn-sm" href={url} download="spt-trade.png">Download</a>}
          </div>
          {msg && <div className="share-sheet-msg" role="status">{msg}</div>}
        </div>
      </div>
    </div>
  )
}
