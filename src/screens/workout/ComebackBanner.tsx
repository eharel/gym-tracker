import type { ComebackSummary } from '../../lib/sessionPlan'
import { describeComebackLifts } from '../../lib/sessionPlan'

/** Explains, once per session, why the weights are below the usual numbers. */
export default function ComebackBanner({ summary, onDismiss }: { summary: ComebackSummary; onDismiss: () => void }) {
  return (
    <div className="bg-caution/10 border border-caution/30 rounded-2xl p-4 flex items-start justify-between gap-3">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-caution">
          Back from a {summary.gapDays}-day break
        </p>
        <p className="text-xs text-ink-secondary mt-0.5">
          Ramping back up: {describeComebackLifts(summary)}. Full weight returns after a
          few sessions, or as soon as you match your pre-break weight.
        </p>
      </div>
      <button
        onClick={onDismiss}
        className="w-6 h-6 flex items-center justify-center text-ink-disabled active:opacity-60 shrink-0"
        aria-label="Dismiss"
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </div>
  )
}

