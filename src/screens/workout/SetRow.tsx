import { useEffect, useRef, useState } from 'react'
import type { SetLog } from '../../types'
import { plateBreakdown } from '../../lib/plates'

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatWeight(w: number | null): string {
  if (w === null) return ''
  return w === 0 ? '0' : String(w)
}

function DeltaBadge({ current, previous }: { current: number | null; previous: number | null }) {
  if (current === null || previous === null) return null
  const delta = current - previous
  if (delta === 0) return null
  const positive = delta > 0
  return (
    <span className={`text-xs font-bold tabular-nums ${positive ? 'text-positive' : 'text-negative'}`}>
      {positive ? '+' : ''}{delta}
    </span>
  )
}

function setTypeLabel(type: SetLog['set_type']): { text: string; className: string } {
  switch (type) {
    case 'warmup':  return { text: 'Warm',  className: 'text-ink-disabled' }
    case 'top':     return { text: 'Top',   className: 'text-accent' }
    case 'backoff': return { text: 'Back',  className: 'text-ink-secondary' }
    case 'working': return { text: 'Work',  className: 'text-ink-secondary' }
    case 'amrap':   return { text: 'AMRAP', className: 'text-positive' }
  }
}

function StepBtn({ label, icon, onClick }: { label: string; icon: 'minus' | 'plus'; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="w-6 h-6 rounded-md bg-elevated border border-edge flex items-center justify-center text-ink-secondary active:opacity-60 shrink-0"
      aria-label={label}
    >
      {icon === 'minus' ? (
        <svg width="10" height="2" viewBox="0 0 10 2" fill="currentColor">
          <rect width="10" height="2" rx="1" />
        </svg>
      ) : (
        <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
          <rect x="4" width="2" height="10" rx="1" />
          <rect y="4" width="10" height="2" rx="1" />
        </svg>
      )}
    </button>
  )
}

/**
 * One logged set: weight and reps with steppers, plus a done checkbox.
 *
 * Layout rule: the inputs sit on a fixed-height row and every hint (plate
 * maths, percentage of top set, deltas) goes on a separate row beneath, so a
 * hint appearing mid-workout never nudges the controls under the user's thumb.
 */
export default function SetRow({
  log,
  prevLog,
  weightStep,
  barWeight,
  topSetWeight,
  onWeightChange,
  onRepsChange,
  onToggleComplete,
}: {
  log: SetLog
  prevLog: SetLog | null
  weightStep: number
  barWeight: number | null
  topSetWeight: number | null
  onWeightChange: (id: string, value: string) => void
  onRepsChange: (id: string, value: string) => void
  onToggleComplete: (id: string) => void
}) {
  const { text, className } = setTypeLabel(log.set_type)
  const isWarmup = log.set_type === 'warmup'
  const completed = log.completed
  const weightInputRef = useRef<HTMLInputElement>(null)


  // Local display state so clearing the field doesn't snap back to target_weight
  const [weightDisplay, setWeightDisplay] = useState(() =>
    formatWeight(log.actual_weight ?? log.target_weight),
  )

  // Sync from props when target recalculates (e.g. top-set weight changed),
  // but only when the input isn't currently focused
  useEffect(() => {
    if (document.activeElement !== weightInputRef.current) {
      setWeightDisplay(formatWeight(log.actual_weight ?? log.target_weight))
    }
  }, [log.actual_weight, log.target_weight])

  function handleWeightInput(e: React.ChangeEvent<HTMLInputElement>) {
    const v = e.target.value
    setWeightDisplay(v)
    onWeightChange(log.id, v)
  }

  function stepWeight(delta: number) {
    const current = parseFloat(weightDisplay) || 0
    const next = Math.max(0, Math.round((current + delta) * 100) / 100)
    const v = String(next)
    setWeightDisplay(v)
    onWeightChange(log.id, v)
  }

  function stepReps(delta: number) {
    const current = log.actual_reps ?? 0
    const next = Math.max(0, current + delta)
    setIsPrefilled(false)
    onRepsChange(log.id, String(next))
  }

  const numericWeight =
    weightDisplay === '' || isNaN(parseFloat(weightDisplay)) ? null : parseFloat(weightDisplay)

  const isBelowTarget =
    isWarmup &&
    log.target_weight !== null &&
    numericWeight !== null &&
    numericWeight < log.target_weight

  // Reps are pre-filled (working sets: from last session; warmups: from the
  // template prescription). Track whether the user has touched the field yet:
  // prefilled = muted + show target range; edited = normal + show delta.
  const [isPrefilled, setIsPrefilled] = useState(
    () =>
      !log.completed &&
      log.actual_reps !== null &&
      (isWarmup
        ? String(log.actual_reps) === log.target_reps
        : prevLog !== null && log.actual_reps === prevLog.actual_reps),
  )

  const isBar = barWeight !== null && isWarmup && log.target_weight === barWeight
  // Per-set plate breakdown — skip the "Bar" row (no plates needed) and blank weights
  const plateStr = barWeight !== null && !isBar && numericWeight ? plateBreakdown(numericWeight, barWeight) : null
  // Percentage of the top-set weight, shown for warmup and backoff sets
  const pctOfTop =
    (isWarmup || log.set_type === 'backoff') && barWeight !== null && topSetWeight && numericWeight
      ? Math.round((numericWeight / topSetWeight) * 100)
      : null

  // "45 + 25 / side · 65%" — whichever of the two is available
  const loadHint = plateStr || pctOfTop !== null ? (
    <span className="text-xs text-ink-disabled tabular-nums leading-tight text-center">
      {[plateStr, pctOfTop !== null ? `${pctOfTop}%` : null].filter(Boolean).join(' · ')}
    </span>
  ) : null

  // Sub-label content — computed here so the info row can be skipped when empty.
  // A warmup under its target is the one case worth flagging over the load hint.
  const weightSubLabel = !isWarmup ? (
    <>
      <DeltaBadge
        current={numericWeight}
        previous={prevLog ? (prevLog.actual_weight ?? prevLog.target_weight) : null}
      />
      {loadHint}
    </>
  ) : isBelowTarget ? (
    <span className="text-xs text-caution tabular-nums">target {log.target_weight}</span>
  ) : loadHint

  // Without a previous log to diff against, keep the target range visible —
  // an empty sub-label leaves no rep goal to aim for (bit alternates hardest)
  const targetRepsSpan = log.target_reps
    ? <span className="text-xs text-ink-disabled tabular-nums">{log.target_reps}</span>
    : null
  const repsDelta = prevLog?.actual_reps != null
    ? <DeltaBadge current={log.actual_reps} previous={prevLog.actual_reps} />
    : targetRepsSpan
  const repsSubLabel = completed
    ? (!isWarmup ? repsDelta : null)
    : (isPrefilled || log.actual_reps === null)
      ? targetRepsSpan
      : (!isWarmup ? repsDelta : null)

  const hasSubLabels = weightSubLabel !== null || repsSubLabel !== null

  return (
    <div className={`py-2 px-3 rounded-lg transition-colors ${completed ? 'bg-positive/5' : 'bg-transparent'}`}>

      {/* ── Input row: always fixed height, never pushed by sub-labels ── */}
      <div className="flex items-center gap-2">
        {/* Set type label */}
        <div className="w-12 shrink-0 text-center">
          <span className={`text-xs font-semibold ${className} ${completed ? 'opacity-50' : ''}`}>
            {text}
          </span>
        </div>

        {/* Weight input */}
        <div className="flex-[2] min-w-0 flex items-center gap-1">
          {isBar ? (
            <>
              {!completed && <div className="w-6 h-6 shrink-0" />}
              <span className={`flex-1 block text-center text-sm font-medium rounded-lg py-2 border
                ${completed
                  ? 'bg-transparent border-transparent text-ink-disabled'
                  : 'bg-elevated border-edge text-ink-secondary'
                }`}>
                Bar
              </span>
              {!completed && <div className="w-6 h-6 shrink-0" />}
            </>
          ) : (
            <>
              {!completed && (
                <StepBtn label={`−${weightStep}`} icon="minus" onClick={() => stepWeight(-weightStep)} />
              )}
              <input
                ref={weightInputRef}
                type="number"
                inputMode="decimal"
                step={weightStep}
                value={weightDisplay}
                onChange={handleWeightInput}
                disabled={completed}
                className={`flex-1 min-w-0 text-center text-sm font-medium rounded-lg py-2 bg-elevated border transition-colors outline-none
                  ${completed
                    ? 'border-transparent text-ink-disabled bg-transparent'
                    : isBelowTarget
                      ? 'border-caution/60 text-caution focus:border-caution'
                      : isWarmup
                        ? 'border-edge text-ink-secondary focus:border-edge-strong'
                        : 'border-edge text-ink focus:border-accent'
                  }`}
              />
              {!completed && (
                <StepBtn label={`+${weightStep}`} icon="plus" onClick={() => stepWeight(weightStep)} />
              )}
            </>
          )}
        </div>

        <div className="w-px self-stretch bg-edge shrink-0" />

        {/* Reps input */}
        <div className="flex-[2] min-w-0 flex items-center gap-1">
          {!completed && (
            <StepBtn label="−1 rep" icon="minus" onClick={() => stepReps(-1)} />
          )}
          <input
            type="number"
            inputMode="numeric"
            step={1}
            value={log.actual_reps ?? ''}
            onFocus={() => setIsPrefilled(false)}
            onChange={e => { setIsPrefilled(false); onRepsChange(log.id, e.target.value) }}
            disabled={completed}
            className={`flex-1 min-w-0 text-center text-sm font-medium rounded-lg py-2 bg-elevated border transition-colors outline-none
              ${completed
                ? 'border-transparent text-ink-disabled bg-transparent'
                : isPrefilled
                  ? 'border-edge/50 text-ink-disabled'
                  : isWarmup
                    ? 'border-edge text-ink-secondary focus:border-edge-strong'
                    : 'border-edge text-ink focus:border-accent'
              }`}
          />
          {!completed && (
            <StepBtn label="+1 rep" icon="plus" onClick={() => stepReps(1)} />
          )}
        </div>

        {/* Done checkbox */}
        <button
          onClick={() => onToggleComplete(log.id)}
          className={`w-8 h-8 shrink-0 rounded-full border-2 flex items-center justify-center transition-colors active:scale-95
            ${completed
              ? 'bg-positive border-positive'
              : 'border-edge-strong bg-transparent'
            }`}
          aria-label={completed ? 'Mark incomplete' : 'Mark complete'}
        >
          {completed && (
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          )}
        </button>
      </div>

      {/* ── Info row: below inputs, never affects their alignment ── */}
      {hasSubLabels && (
        <div className="flex gap-2 mt-0.5">
          <div className="w-12 shrink-0" />
          <div className="flex-[2] flex flex-col items-center">{weightSubLabel}</div>
          <div className="w-px shrink-0" />
          <div className="flex-[2] flex items-center justify-center">{repsSubLabel}</div>
          <div className="w-8 shrink-0" />
        </div>
      )}

    </div>
  )
}

