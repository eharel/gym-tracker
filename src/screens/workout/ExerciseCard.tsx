import { useState } from 'react'
import { useUnit } from '../../lib/units'
import { barWeightForType } from '../../lib/calculations'
import type { ComebackInfo } from '../../lib/calculations'
import type { ExerciseTemplate, SetLog } from '../../types'
import SetRow from './SetRow'

/** A per-exercise note, with its row id once it has been saved. */
export interface NoteEntry {
  id?: string
  text: string
}

/**
 * One exercise in a live session: its sets, its status badges and its note.
 *
 * Collapses itself once every working set is ticked, so a long workout keeps
 * the next thing to do near the top of the screen.
 */
export default function ExerciseCard({
  exercise,
  sets,
  prevSets,
  refSets,
  onAddSet,
  onRemoveSet,
  addingSet,
  comeback,
  note,
  staleness,
  unmarkedLastTime,
  onReviewLast,
  skipped,
  altName,
  isSwapped,
  onSwap,
  swapping,
  onWeightChange,
  onRepsChange,
  onToggleComplete,
  onSkip,
  onNoteChange,
}: {
  exercise: ExerciseTemplate
  sets: SetLog[]
  prevSets: SetLog[]
  /** Logs from the session the weights were derived from (may be older than prevSets). */
  refSets: SetLog[]
  onAddSet: (exerciseId: string) => void
  onRemoveSet: (logId: string) => void
  addingSet: boolean
  /** This lift's own comeback ramp, if it's in one. */
  comeback?: ComebackInfo
  note: NoteEntry
  staleness: number
  /** Non-warmup sets left unticked the last time this movement was performed. */
  unmarkedLastTime: number
  onReviewLast?: () => void
  skipped: boolean
  altName: string | null
  isSwapped: boolean
  onSwap?: () => void
  swapping?: boolean
  onWeightChange: (id: string, value: string) => void
  onRepsChange: (id: string, value: string) => void
  onToggleComplete: (id: string) => void
  onSkip: (id: string, skipped: boolean) => void
  onNoteChange: (exerciseId: string, text: string) => void
}) {
  const unit = useUnit()
  const workingSets = sets.filter(s => s.set_type !== 'warmup')
  const allDone = workingSets.length > 0 && workingSets.every(s => s.completed)
  const completedCount = workingSets.filter(s => s.completed).length
  // Auto-collapse when all sets are done; manual expand overrides until allDone resets
  const [manuallyExpanded, setManuallyExpanded] = useState(false)
  const collapsed = allDone && !manuallyExpanded

  const barWeight = barWeightForType(exercise.bar_type)

  // Sets logged beyond what the template prescribes can be removed again
  const prescribedSets = exercise.working_set_type === 'top_set'
    ? 1 + exercise.backoff_set_count
    : exercise.working_set_count
  const lastWorkingSet = workingSets[workingSets.length - 1]
  const canRemoveExtra =
    workingSets.length > prescribedSets && lastWorkingSet != null && !lastWorkingSet.completed

  // Current working weight for the collapsed summary line
  const topSet = sets.find(s => s.set_type === 'top') ?? sets.find(s => s.set_type === 'working')
  const workingWeight = topSet?.actual_weight ?? topSet?.target_weight ?? null

  // Auto-progression happened at init when the pre-filled target sits exactly
  // one increment above the reference session's weight (the session weights
  // were derived from — not necessarily the newest) and wasn't overridden —
  // announce it so the jump doesn't look like a mystery edit
  const refTopSet = refSets.find(s => s.set_type === 'top' && s.completed)
    ?? refSets.find(s => s.set_type === 'working' && s.completed)
  const refTopWeight = refTopSet?.actual_weight ?? refTopSet?.target_weight ?? null
  const progressed =
    topSet != null && !topSet.is_weight_override &&
    refTopWeight !== null && topSet.target_weight === refTopWeight + exercise.weight_increment

  return (
    <div className={`bg-surface/80 border rounded-2xl overflow-hidden transition-opacity ${
      skipped ? 'opacity-40 border-edge' : allDone ? 'border-positive/30' : 'border-edge shadow-card'
    }`}>
      {/*
        Header — tapping anywhere collapses/expands. Deliberately a <div> and
        not a <button>: it contains the swap and skip controls, and a native
        button nested in a native button is invalid HTML whose inner click the
        browser never delivers. The chevron below is the real, focusable
        control; this onClick is a pointer-only convenience on top of it.
      */}
      <div
        onClick={() => setManuallyExpanded(e => !e)}
        className="w-full px-4 pt-4 pb-3 flex items-center gap-3 text-left active:opacity-70"
      >
        <div className={`w-5 h-5 shrink-0 rounded-full border-2 flex items-center justify-center transition-colors ${
          allDone ? 'bg-positive border-positive' : skipped ? 'border-edge' : 'border-edge-strong'
        }`}>
          {(allDone || skipped) && (
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <h3 className={`font-bold text-base leading-tight ${allDone ? 'text-ink-secondary' : 'text-ink'}`}>
              {exercise.name}
            </h3>
            {staleness >= 3 && (
              <span className="text-caution text-xs" title={`No progress in ${staleness} sessions`}>●</span>
            )}
            {staleness >= 1 && staleness < 3 && (
              <span className="text-ink-disabled text-xs" title={`No progress in ${staleness} session${staleness > 1 ? 's' : ''}`}>●</span>
            )}
            {unmarkedLastTime > 0 && onReviewLast && (
              <button
                onClick={e => { e.stopPropagation(); onReviewLast() }}
                className="text-xs px-2 py-0.5 rounded-lg border border-caution/40 text-caution bg-caution/10 flex items-center gap-1 shrink-0 active:opacity-70"
                title="A set was left unticked last time, so this weight may be held back"
              >
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
                </svg>
                {unmarkedLastTime} unmarked
              </button>
            )}
            {onSwap && altName && (
              <button
                onClick={e => { e.stopPropagation(); onSwap() }}
                disabled={swapping}
                className={`text-xs px-2 py-0.5 rounded-lg border flex items-center gap-1 shrink-0 transition-colors active:opacity-70 ${
                  isSwapped
                    ? 'border-accent/40 text-accent bg-accent/10'
                    : 'border-edge text-ink-disabled bg-elevated'
                } ${swapping ? 'opacity-50' : ''}`}
              >
                {swapping ? (
                  <span className="w-3 h-3 border border-current border-t-transparent rounded-full animate-spin inline-block" />
                ) : (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M7 16V4m0 0L3 8m4-4 4 4" />
                    <path d="M17 8v12m0 0 4-4m-4 4-4-4" />
                  </svg>
                )}
                {altName}
              </button>
            )}
          </div>
          {collapsed ? (
            <span className="text-xs text-ink-disabled">
              {skipped ? 'Skipped' : `${completedCount}/${workingSets.length} sets`}
              {workingWeight != null && !skipped ? ` · ${workingWeight} ${unit.label}` : ''}
            </span>
          ) : (
            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
              {exercise.rpe_target && (
                <span className="text-xs text-ink-secondary">RPE {exercise.rpe_target}</span>
              )}
              {progressed && (
                <span className="text-xs font-semibold text-positive bg-positive/10 border border-positive/25 rounded px-1.5 py-0.5 flex items-center gap-1">
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
                    <polyline points="17 6 23 6 23 12" />
                  </svg>
                  +{exercise.weight_increment} {unit.label} · earned last time
                </span>
              )}
              {comeback && (
                <span className="text-xs font-semibold text-caution bg-caution/10 border border-caution/25 rounded px-1.5 py-0.5">
                  {Math.round(comeback.factor * 100)}% · coming back {comeback.comebackSessionsDone + 1}/{comeback.comebackSessionsTotal}
                </span>
              )}
              {exercise.notes && (
                <span className="text-xs text-ink-disabled leading-snug">{exercise.notes}</span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!collapsed && (
            <button
              onClick={e => { e.stopPropagation(); onSkip(exercise.id, !skipped) }}
              aria-pressed={skipped}
              className={`text-xs font-medium px-3 py-1.5 rounded-lg border transition-colors ${
                skipped
                  ? 'border-edge text-ink-disabled bg-transparent'
                  : 'border-caution/40 text-caution bg-caution/10'
              }`}
            >
              {skipped ? 'Skipped' : 'Skip'}
            </button>
          )}
          <button
            onClick={e => { e.stopPropagation(); setManuallyExpanded(x => !x) }}
            aria-expanded={!collapsed}
            aria-label={collapsed ? `Expand ${exercise.name}` : `Collapse ${exercise.name}`}
            className="flex items-center justify-center active:opacity-60"
          >
            <svg
              width="14" height="14" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
              className={`text-ink-disabled transition-transform ${collapsed ? '' : 'rotate-180'}`}
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
        </div>
      </div>

      {/* Expandable content */}
      {!collapsed && !skipped && (
        <>
          {/* Column headers */}
          {sets.length > 0 && (
            <div className="flex items-center gap-2 px-3 pb-1">
              <div className="w-12 shrink-0 text-center">
                <span className="text-xs text-ink-disabled">Type</span>
              </div>
              <div className="flex-1 text-center">
                <span className="text-xs text-ink-disabled">Weight</span>
              </div>
              <div className="flex-1 text-center">
                <span className="text-xs text-ink-disabled">Reps</span>
              </div>
              <div className="w-8 shrink-0" />
            </div>
          )}

          {/* Set rows */}
          <div className="px-1 pb-3 flex flex-col gap-0.5">
            {sets.map(log => (
              <SetRow
                key={log.id}
                log={log}
                prevLog={prevSets.find(p => p.set_index === log.set_index && p.set_type === log.set_type) ?? null}
                weightStep={exercise.rounding_increment}
                barWeight={barWeight}
                topSetWeight={workingWeight}
                onWeightChange={onWeightChange}
                onRepsChange={onRepsChange}
                onToggleComplete={onToggleComplete}
              />
            ))}
          </div>

          {/* Extra-set controls — the template prescribes a count, but an
              unplanned set should still be loggable without editing it */}
          <div className="px-3 pb-2 flex items-center gap-3">
            <button
              onClick={() => onAddSet(exercise.id)}
              disabled={addingSet}
              className="text-xs font-medium text-ink-secondary active:opacity-60 disabled:opacity-40 flex items-center gap-1"
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              {addingSet ? 'Adding…' : 'Add set'}
            </button>
            {canRemoveExtra && (
              <button
                onClick={() => onRemoveSet(lastWorkingSet!.id)}
                className="text-xs font-medium text-ink-disabled active:opacity-60 flex items-center gap-1"
              >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                Remove extra
              </button>
            )}
          </div>

          {/* Per-exercise notes */}
          <div className="px-3 pb-3">
            <textarea
              value={note.text}
              onChange={e => onNoteChange(exercise.id, e.target.value)}
              placeholder="Notes for this exercise…"
              rows={2}
              className="w-full text-sm text-ink-secondary bg-elevated/60 border border-edge rounded-xl px-3 py-2 placeholder:text-ink-disabled resize-none outline-none focus:border-edge-strong transition-colors"
            />
          </div>
        </>
      )}
    </div>
  )
}

