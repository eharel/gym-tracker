import { useState } from 'react'

/**
 * A folded block of prose (warmup and cooldown text).
 *
 * Deliberately NOT button-shaped: a chevron leading flat small-caps text reads
 * as "there is content folded away here" rather than as an action to take.
 */
export default function CollapsibleBlock({ title, text }: { title: string; text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="px-1">
      <button
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className="flex items-center gap-1.5 py-1 text-left active:opacity-70"
      >
        <svg
          width="12" height="12" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
          className={`text-ink-disabled transition-transform ${open ? 'rotate-90' : ''}`}
        >
          <polyline points="9 18 15 12 9 6" />
        </svg>
        <span className="text-xs font-semibold uppercase tracking-widest text-ink-disabled">{title}</span>
      </button>
      {open && (
        <p className="text-sm text-ink-secondary leading-relaxed pt-1 pb-2 pl-5">{text}</p>
      )}
    </div>
  )
}
