import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  createSession,
  createSetLogs,
  deleteSetLog,
  getExerciseNotes,
  getExerciseTemplate,
  getSession,
  getSetLogsForExercise,
  getPreviousSession,
  getSetLogsForSession,
  getWorkoutTemplate,
  touchSessionEnd,
  saveExerciseNote,
  updateSetLog,
} from '../lib/db'
import {
  barWeightForType,
  calcBackoffWeight,
  calcDumbbellWarmup,
  calcStaleness,
  calcWarmupWeight,
  initializeSession,
  isWorkingSet,
} from '../lib/calculations'
import type { ComebackInfo } from '../lib/calculations'
import { planSession, summarizeComebacks } from '../lib/sessionPlan'
import type { ExerciseTemplate, Session, SetLog, WorkoutTemplate } from '../types'
import RestTimer from '../components/RestTimer'
import CollapsibleBlock from '../components/CollapsibleBlock'
import ComebackBanner from './workout/ComebackBanner'
import ExerciseCard, { type NoteEntry } from './workout/ExerciseCard'

// ─── Types ───────────────────────────────────────────────────────────────────

interface WorkoutData {
  session: Session
  template: WorkoutTemplate
  exercises: ExerciseTemplate[]
  setLogs: SetLog[]
  lastSetLogs: SetLog[]           // each exercise's last performance (display comparison)
  refLogs: SetLog[]               // what each exercise's weights derived from
  stalenessMap: Record<string, number>
  comebacks: Record<string, ComebackInfo>   // per exercise id; absent = full weight
  // Maps primary exercise ID → its alternate ExerciseTemplate (preloaded)
  altExercises: Map<string, ExerciseTemplate>
}

type ExerciseGroup =
  | ExerciseTemplate
  | { superset: string; items: ExerciseTemplate[] }

// ─── Helpers ─────────────────────────────────────────────────────────────────

// ─── Stepper button ───────────────────────────────────────────────────────────

// ─── Set row ─────────────────────────────────────────────────────────────────

// ─── Exercise card ────────────────────────────────────────────────────────────

// ─── Comeback banner ──────────────────────────────────────────────────────────

// ─── Screen ──────────────────────────────────────────────────────────────────

export default function WorkoutScreen() {
  const { sessionId } = useParams<{ sessionId: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  /** Where "Done" goes back to, when this screen was opened from another one. */
  const returnTo = (location.state as { returnTo?: string } | null)?.returnTo ?? null

  const [data, setData] = useState<WorkoutData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const [completing, setCompleting] = useState(false)
  const [notes, setNotes] = useState<Record<string, NoteEntry>>({})
  const [restSignal, setRestSignal] = useState(0)
  const [comebackDismissed, setComebackDismissed] = useState(false)
  // primary exercise ID → currently showing alternate
  const [swappedToAlt, setSwappedToAlt] = useState<Set<string>>(new Set())
  const [swapping, setSwapping] = useState<string | null>(null)
  const [addingSet, setAddingSet] = useState<string | null>(null)
  const [prevSessionId, setPrevSessionId] = useState<string | null>(null)

  /** A session that is already completed opens read-write but never re-completes:
   *  it is being corrected, not performed. */
  const editing = !!data?.session.completed_at

  const pendingUpdates = useRef<Map<string, Partial<SetLog>>>(new Map())
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const noteFlushTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  // Keep a ref so note flush closures always see the latest state
  const notesRef = useRef<Record<string, NoteEntry>>({})
  useEffect(() => { notesRef.current = notes }, [notes])

  // The previous outing of this same workout — the one whose unticked sets
  // would be holding today's weights back.
  const liveSessionId = editing ? null : data?.session.id
  useEffect(() => {
    if (!liveSessionId) { setPrevSessionId(null); return }
    let cancelled = false
    getPreviousSession(liveSessionId)
      .then(p => { if (!cancelled) setPrevSessionId(p?.id ?? null) })
      .catch(() => { if (!cancelled) setPrevSessionId(null) })
    return () => { cancelled = true }
  }, [liveSessionId])

  async function buildStalenessMap(exercises: ExerciseTemplate[]): Promise<Record<string, number>> {
    const entries = await Promise.all(
      exercises.map(async ex => {
        const logs = await getSetLogsForExercise(ex.id, 20)
        return [ex.id, calcStaleness(ex.id, logs)] as const
      }),
    )
    return Object.fromEntries(entries)
  }

  async function loadAltExercises(exercises: ExerciseTemplate[]): Promise<Map<string, ExerciseTemplate>> {
    const alts = new Map<string, ExerciseTemplate>()
    const toFetch = exercises.filter(e => e.alternate_exercise_id)
    if (toFetch.length === 0) return alts
    await Promise.all(toFetch.map(async e => {
      const alt = await getExerciseTemplate(e.alternate_exercise_id!)
      if (alt) alts.set(e.id, alt)
    }))
    return alts
  }

  async function load() {
    try {
      let session: Session
      let template: WorkoutTemplate
      let setLogs: SetLog[]

      if (sessionId === 'new') {
        const templateId = searchParams.get('template')
        if (!templateId) throw new Error('No template specified')
        const t = await getWorkoutTemplate(templateId)
        if (!t) throw new Error('Workout not found')
        template = t

        // Built from each exercise's movement history (not this workout's own
        // past sessions): weights, a skipped lift's fallback to the last time
        // it was actually done, and per-exercise comeback ramps
        const plan = await planSession(templateId)

        session = await createSession(templateId)
        // Alternate-only exercises get no set logs here — they enter a
        // session via the swap button, using the same plan
        const newLogs = initializeSession(plan.exercises, plan.refLogs, plan.factors)
        setLogs = await createSetLogs(session.id, newLogs)

        navigate(`/workout/${session.id}`, { replace: true })

        const [stalenessMap, altExercises] = await Promise.all([
          buildStalenessMap(plan.exercises),
          loadAltExercises(plan.exercises),
        ])
        setData({
          session, template, exercises: plan.exercises, setLogs,
          lastSetLogs: plan.lastLogs, refLogs: plan.refLogs,
          stalenessMap, comebacks: plan.comebacks, altExercises,
        })
        setNotes({})
      } else {
        if (!sessionId) throw new Error('No session ID')
        // Load the session and its own workout by id — resuming must bind to
        // exactly this session's workout, even from a program that's no
        // longer active (e.g. reopening an old A/B session)
        const s = await getSession(sessionId)
        if (!s) throw new Error('Session not found')
        session = s
        const t = await getWorkoutTemplate(session.workout_template_id)
        if (!t) throw new Error('Workout not found')
        template = t

        setLogs = await getSetLogsForSession(sessionId)
        // Same plan the session was initialized from: exclude it from its own
        // history and evaluate comebacks as of when it started
        const plan = await planSession(template.id, {
          excludeSessionId: sessionId,
          now: new Date(session.started_at),
        })

        const [existingNotes, stalenessMap, altExercises] = await Promise.all([
          getExerciseNotes(sessionId),
          buildStalenessMap(plan.exercises),
          loadAltExercises(plan.exercises),
        ])
        const notesMap: Record<string, NoteEntry> = {}
        existingNotes.forEach(n => {
          notesMap[n.exercise_template_id] = { id: n.id, text: n.note }
        })

        setData({
          session, template, exercises: plan.exercises, setLogs,
          lastSetLogs: plan.lastLogs, refLogs: plan.refLogs,
          stalenessMap, comebacks: plan.comebacks, altExercises,
        })
        setNotes(notesMap)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load workout')
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [sessionId])

  // ── Set log writes (debounced) ──────────────────────────────────────────────

  function scheduleFlush(logId: string, updates: Partial<SetLog>) {
    pendingUpdates.current.set(logId, {
      ...(pendingUpdates.current.get(logId) ?? {}),
      ...updates,
    })
    if (flushTimer.current) clearTimeout(flushTimer.current)
    flushTimer.current = setTimeout(flushPending, 800)
  }

  async function flushPending() {
    const batch = new Map(pendingUpdates.current)
    pendingUpdates.current.clear()
    await Promise.all(
      Array.from(batch.entries()).map(([id, updates]) => updateSetLog(id, updates)),
    )
  }

  function updateLog(logId: string, patch: Partial<SetLog>) {
    setData(prev => {
      if (!prev) return prev
      return {
        ...prev,
        setLogs: prev.setLogs.map(l => l.id === logId ? { ...l, ...patch } : l),
      }
    })
    scheduleFlush(logId, patch)
  }

  function handleWeightChange(logId: string, value: string) {
    const log = data?.setLogs.find(l => l.id === logId)
    if (!log) return

    const parsed = value === '' ? null : parseFloat(value)
    const weight = parsed === null || isNaN(parsed) ? null : parsed
    const isOverride = weight !== log.target_weight
    updateLog(logId, { actual_weight: weight, is_weight_override: isOverride })

    // When top set weight changes, recalculate warmup + backoff targets for this exercise
    if (log.set_type === 'top' && weight !== null && data) {
      const exercise = data.exercises.find(e => e.id === log.exercise_template_id)
      if (!exercise) return

      setData(prev => {
        if (!prev) return prev
        const updatedLogs = prev.setLogs.map(l => {
          if (l.exercise_template_id !== exercise.id) return l
          if (l.completed) return l
          if (l.set_type === 'warmup' && exercise.warmup_rule === 'percentage_of_top_set' && exercise.warmup_percentages) {
            const pct = exercise.warmup_percentages[l.set_index]
            if (pct === undefined) return l
            return { ...l, target_weight: calcWarmupWeight(weight, pct, exercise.rounding_increment, barWeightForType(exercise.bar_type) ?? 45) }
          }
          if (l.set_type === 'warmup' && exercise.warmup_rule === 'dumbbell_percentage') {
            return { ...l, target_weight: calcDumbbellWarmup(weight, exercise.warmup_db_percentage ?? 0.325, exercise.rounding_increment) }
          }
          if (l.set_type === 'backoff' && exercise.backoff_percentage) {
            return { ...l, target_weight: calcBackoffWeight(weight, exercise.backoff_percentage, exercise.rounding_increment) }
          }
          return l
        })
        return { ...prev, setLogs: updatedLogs }
      })
    }
  }

  function handleRepsChange(logId: string, value: string) {
    const reps = value === '' ? null : parseInt(value, 10)
    updateLog(logId, { actual_reps: isNaN(reps as number) ? null : reps })
  }

  async function handleToggleComplete(logId: string) {
    const log = data?.setLogs.find(l => l.id === logId)
    if (!log) return
    const newCompleted = !log.completed
    // A set completed at the prescribed weight records that weight: an empty
    // actual_weight left every such set invisible to progress, history, PRs
    // and staleness. is_weight_override stays false, so "accepted the
    // target" remains distinguishable from "typed a weight".
    const patch: Partial<SetLog> = { completed: newCompleted }
    if (newCompleted && log.actual_weight === null && log.target_weight !== null) {
      patch.actual_weight = log.target_weight
    }
    updateLog(logId, patch)
    // Write now, together with any weight/rep edit still waiting on the debounce
    if (flushTimer.current) clearTimeout(flushTimer.current)
    await flushPending()
    // Kick off rest timer when any non-warmup set is marked complete
    if (newCompleted && log.set_type !== 'warmup') {
      setRestSignal(s => s + 1)
    }
  }

  // ── Note writes (debounced 1.5 s) ──────────────────────────────────────────

  function handleNoteChange(exerciseId: string, text: string) {
    setNotes(prev => ({
      ...prev,
      [exerciseId]: { ...(prev[exerciseId] ?? {}), text },
    }))

    const existing = noteFlushTimers.current.get(exerciseId)
    if (existing) clearTimeout(existing)

    // Capture session ID and existing note ID now; text is fresh in the closure
    const sid = data?.session.id
    const existingId = notesRef.current[exerciseId]?.id

    const timer = setTimeout(async () => {
      if (!sid) return
      const saved = await saveExerciseNote(sid, exerciseId, text, existingId)
      if (saved) {
        setNotes(prev => ({ ...prev, [exerciseId]: { id: saved.id, text: saved.note } }))
      } else if (!text.trim()) {
        setNotes(prev => { const next = { ...prev }; delete next[exerciseId]; return next })
      }
    }, 1500)

    noteFlushTimers.current.set(exerciseId, timer)
  }

  /** Writes out every debounced set-log and note edit. */
  async function flushAll(sid: string) {
    if (flushTimer.current) clearTimeout(flushTimer.current)
    await flushPending()
    noteFlushTimers.current.forEach(t => clearTimeout(t))
    noteFlushTimers.current.clear()
    await Promise.all(
      Object.entries(notesRef.current)
        .filter(([, v]) => v.text.trim())
        .map(([exerciseId, v]) => saveExerciseNote(sid, exerciseId, v.text, v.id)),
    )
  }

  /** Opens another session for correction, remembering the way back. */
  async function goToSession(id: string) {
    if (!data) return
    await flushAll(data.session.id)
    navigate(`/workout/${id}`, { state: { returnTo: `/workout/${data.session.id}` } })
  }

  /**
   * Leaves a past session being corrected. The session stays completed and its
   * times stay as they were unless explicitly asked otherwise — the usual edit
   * is a rep or a missed tick, not a change to when the workout happened.
   *
   * If we came from a session still in progress, its prescribed weights were
   * computed before this correction, so they are rebuilt on the way back.
   */
  async function handleDoneEditing(updateEndTime: boolean) {
    if (!data || completing) return
    setCompleting(true)
    try {
      await flushAll(data.session.id)
      if (updateEndTime) await touchSessionEnd(data.session.id)

      const back = returnTo ?? `/sessions/${data.session.id}`
      const live = back.match(/^\/workout\/(.+)$/)
      if (live) {
        const { recomputeSessionTargets } = await import('../lib/sessionPlan')
        await recomputeSessionTargets(live[1])
      }
      navigate(back, { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save changes')
      setCompleting(false)
    }
  }

  async function handleCompleteSession() {
    if (!data) return

    // Guard the one consequential tap: completing with unlogged working sets
    // is usually a misclick (it has happened) — ask only in that case
    const remaining = data.setLogs.filter(
      l => !skipped.has(l.exercise_template_id) && isWorkingSet(l.set_type) && !l.completed,
    ).length
    if (remaining > 0 && !confirm(
      `${remaining} working set${remaining === 1 ? '' : 's'} not logged — complete the session anyway?`,
    )) return

    setCompleting(true)
    await flushAll(data.session.id)

    const { completeSession } = await import('../lib/db')
    await completeSession(data.session.id)
    navigate(`/summary/${data.session.id}`, { replace: true })
  }

  function handleSkip(exerciseId: string, skip: boolean) {
    setSkipped(prev => {
      const next = new Set(prev)
      if (skip) next.add(exerciseId)
      else next.delete(exerciseId)
      return next
    })
  }

  // Ad-hoc extra set — clones the last working set's type/target so an
  // unplanned set can be logged without editing the template
  async function handleAddSet(exerciseId: string) {
    if (!data || addingSet) return
    const existing = data.setLogs
      .filter(l => l.exercise_template_id === exerciseId)
      .sort((a, b) => a.set_index - b.set_index)
    const lastWorking = [...existing].reverse().find(l => l.set_type !== 'warmup')
    if (!lastWorking) return

    const ex = data.exercises.find(e => e.id === exerciseId)
      ?? [...data.altExercises.values()].find(e => e.id === exerciseId)

    let setType = lastWorking.set_type
    let targetWeight = lastWorking.actual_weight ?? lastWorking.target_weight
    let targetReps = lastWorking.target_reps

    // A top-set exercise that defines a backoff percentage but prescribes no
    // backoff sets gets an *optional* one: adding after the top set computes
    // it the normal way instead of cloning the top set's weight
    if (ex && lastWorking.set_type === 'top' && ex.backoff_percentage && targetWeight !== null) {
      setType = 'backoff'
      targetWeight = calcBackoffWeight(targetWeight, ex.backoff_percentage, ex.rounding_increment)
      targetReps = ex.backoff_rep_target ?? targetReps
    }

    setAddingSet(exerciseId)
    try {
      const [created] = await createSetLogs(data.session.id, [{
        exercise_template_id: exerciseId,
        set_index: (existing[existing.length - 1]?.set_index ?? -1) + 1,
        set_type: setType,
        target_weight: targetWeight,
        actual_weight: null,
        target_reps: targetReps,
        actual_reps: null,
        is_weight_override: false,
        completed: false,
      }])
      setData(prev => prev ? { ...prev, setLogs: [...prev.setLogs, created] } : prev)
    } finally {
      setAddingSet(null)
    }
  }

  async function handleRemoveSet(logId: string) {
    if (!data) return
    setData(prev => prev ? { ...prev, setLogs: prev.setLogs.filter(l => l.id !== logId) } : prev)
    await deleteSetLog(logId)
  }

  async function handleSwap(primaryExerciseId: string) {
    if (!data || swapping) return

    if (swappedToAlt.has(primaryExerciseId)) {
      setSwappedToAlt(prev => { const next = new Set(prev); next.delete(primaryExerciseId); return next })
      return
    }

    const altExercise = data.altExercises.get(primaryExerciseId)
    if (!altExercise) return

    setSwapping(primaryExerciseId)
    try {
      // Only create set logs for the alternate once per session
      const altLogsExist = data.setLogs.some(l => l.exercise_template_id === altExercise.id)
      if (!altLogsExist) {
        // refLogs already hold the alternate's last-performed session
        // (properly grouped), so init gets correct weights AND progression —
        // a raw multi-session log pile broke the all-sets-hit-target check
        const altPrevLogs = (data.refLogs ?? []).filter(l => l.exercise_template_id === altExercise.id)
        const newLogs = initializeSession([altExercise], altPrevLogs, data.comebacks[altExercise.id]?.factor)
        const created = await createSetLogs(data.session.id, newLogs)
        setData(prev => prev ? { ...prev, setLogs: [...prev.setLogs, ...created] } : prev)
      }
      setSwappedToAlt(prev => new Set(prev).add(primaryExerciseId))
    } finally {
      setSwapping(null)
    }
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  if (error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6">
        <p className="text-negative text-sm text-center">{error}</p>
        <button onClick={() => navigate('/')} className="text-sm text-ink-secondary underline">
          Back to home
        </button>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  const { template, exercises, setLogs } = data
  const comebackSummary = summarizeComebacks(data.comebacks, exercises)

  const allWorkingSetsComplete = setLogs
    .filter(l => !skipped.has(l.exercise_template_id) && isWorkingSet(l.set_type))
    .every(l => l.completed)

  // Group consecutive superset exercises so they can be rendered together
  const exerciseGroups: ExerciseGroup[] = []
  let i = 0
  while (i < exercises.length) {
    const e = exercises[i]
    if (e.superset_group) {
      const group: ExerciseTemplate[] = [e]
      while (i + 1 < exercises.length && exercises[i + 1].superset_group === e.superset_group) {
        i++
        group.push(exercises[i])
      }
      // Only render as a grouped block if ≥2 exercises share the tag
      exerciseGroups.push(group.length > 1 ? { superset: e.superset_group, items: group } : e)
    } else {
      exerciseGroups.push(e)
    }
    i++
  }

  function renderCard(primaryExercise: ExerciseTemplate) {
    const isSwapped = swappedToAlt.has(primaryExercise.id)
    const altExercise = data!.altExercises?.get(primaryExercise.id)
    const activeExercise = isSwapped && altExercise ? altExercise : primaryExercise

    const exerciseSets = setLogs
      .filter(l => l.exercise_template_id === activeExercise.id)
      .sort((a, b) => a.set_index - b.set_index)
    // Last time this movement was performed, in any workout or program
    const prevExerciseSets = data!.lastSetLogs
      .filter(l => l.exercise_template_id === activeExercise.id)
      .sort((a, b) => a.set_index - b.set_index)
    const refExerciseSets = data!.refLogs
      .filter(l => l.exercise_template_id === activeExercise.id)

    // The label shown on the swap button is always the OTHER option
    const altName = isSwapped ? primaryExercise.name : (altExercise?.name ?? null)

    // An unticked set last time means the prescription went unmet, so this
    // weight is being held back — surface it while it can still be corrected.
    // Warmups never reach here: getMovementHistory filters them out.
    const unmarkedPrev = editing ? [] : prevExerciseSets.filter(l => !l.completed)
    const reviewSessionId = unmarkedPrev[0]?.session_id

    return (
      <ExerciseCard
        key={primaryExercise.id}
        exercise={activeExercise}
        sets={exerciseSets}
        prevSets={prevExerciseSets}
        refSets={refExerciseSets}
        onAddSet={handleAddSet}
        onRemoveSet={handleRemoveSet}
        addingSet={addingSet === activeExercise.id}
        comeback={data!.comebacks[activeExercise.id]}
        note={notes[activeExercise.id] ?? { text: '' }}
        staleness={data!.stalenessMap[activeExercise.id] ?? 0}
        unmarkedLastTime={unmarkedPrev.length}
        onReviewLast={reviewSessionId ? () => goToSession(reviewSessionId) : undefined}
        skipped={skipped.has(primaryExercise.id)}
        altName={altName}
        isSwapped={isSwapped}
        onSwap={altExercise ? () => handleSwap(primaryExercise.id) : undefined}
        swapping={swapping === primaryExercise.id}
        onWeightChange={handleWeightChange}
        onRepsChange={handleRepsChange}
        onToggleComplete={handleToggleComplete}
        onSkip={(_, s) => handleSkip(primaryExercise.id, s)}
        onNoteChange={handleNoteChange}
      />
    )
  }

  return (
    <div className="min-h-screen">
      <RestTimer startSignal={restSignal} />
      <div className="max-w-md mx-auto px-4 py-8 flex flex-col gap-4">

        {/* Header */}
        <div className="flex items-center gap-3 mb-2">
          <button
            onClick={() => (editing ? handleDoneEditing(false) : navigate('/'))}
            className="w-9 h-9 flex items-center justify-center rounded-xl bg-surface border border-edge text-ink-secondary active:opacity-70 shrink-0"
            aria-label={editing ? 'Back' : 'Back to home'}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-xl font-bold text-ink">{template.name}</h1>
            <p className="text-xs text-ink-secondary">
              {new Date(data.session.started_at)
                .toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}
            </p>
          </div>
          {prevSessionId && (
            <button
              onClick={() => goToSession(prevSessionId)}
              className="shrink-0 flex items-center gap-1 px-2.5 h-9 rounded-xl bg-surface border border-edge text-xs font-medium text-ink-secondary active:opacity-70"
              title="Open the previous session of this workout to correct it"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="1 4 1 10 7 10" />
                <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
              </svg>
              Previous
            </button>
          )}
        </div>

        {/* Correcting an earlier session, not performing one */}
        {editing && (
          <div className="rounded-xl border border-caution/40 bg-caution/10 px-3 py-2.5 flex items-start gap-2">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-caution mt-0.5 shrink-0">
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
              <path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4Z" />
            </svg>
            <p className="text-xs text-caution leading-relaxed">
              Editing a past session. Changes save as you go and its recorded times stay as they are.
            </p>
          </div>
        )}

        {/* Comeback banner */}
        {comebackSummary && !comebackDismissed && (
          <ComebackBanner
            summary={comebackSummary}
            onDismiss={() => setComebackDismissed(true)}
          />
        )}

        {/* Warmup */}
        {template.warmup_text && (
          <CollapsibleBlock title="Warmup" text={template.warmup_text} />
        )}

        {/* Exercise cards — supersets get a visual left-bar connector */}
        {exerciseGroups.map(group => {
          if ('superset' in group) {
            return (
              <div key={group.superset} className="flex gap-2.5">
                {/* Vertical accent line connecting the group */}
                <div className="flex flex-col items-center pt-6 pb-1 shrink-0">
                  <div className="w-0.5 flex-1 bg-accent/25 rounded-full" />
                </div>
                <div className="flex-1 min-w-0 flex flex-col gap-2">
                  <p className="text-xs text-accent/70 font-semibold uppercase tracking-widest px-1">
                    Superset
                  </p>
                  {group.items.map(renderCard)}
                </div>
              </div>
            )
          }
          return renderCard(group as ExerciseTemplate)
        })}

        {/* Cooldown */}
        {template.cooldown_text && (
          <CollapsibleBlock title="Cooldown" text={template.cooldown_text} />
        )}

        {/* Finish: complete a live session, or leave one being corrected */}
        <div className="pt-2 pb-8 flex flex-col gap-2">
          {editing ? (
            <>
              <button
                onClick={() => handleDoneEditing(false)}
                disabled={completing}
                className={`w-full font-bold rounded-2xl py-4 min-h-touch text-base transition-all
                  bg-positive text-gray-900 active:opacity-80 shadow-elevated
                  ${completing ? 'opacity-50' : ''}`}
              >
                {completing ? 'Saving…' : 'Done'}
              </button>
              <button
                onClick={() => handleDoneEditing(true)}
                disabled={completing}
                className="w-full rounded-2xl py-3 min-h-touch text-xs font-medium bg-surface border border-edge text-ink-secondary active:opacity-70 disabled:opacity-50"
              >
                Done, and set the end time to now
              </button>
            </>
          ) : (
            <button
              onClick={handleCompleteSession}
              disabled={completing}
              className={`w-full font-bold rounded-2xl py-4 min-h-touch text-base transition-all
                ${allWorkingSetsComplete
                  ? 'bg-positive text-gray-900 active:opacity-80 shadow-elevated'
                  : 'bg-surface border border-edge text-ink-secondary'
                }
                ${completing ? 'opacity-50' : ''}
              `}
            >
              {completing ? 'Saving…' : allWorkingSetsComplete ? 'Complete Session' : 'Complete Session (sets remaining)'}
            </button>
          )}
        </div>

      </div>
    </div>
  )
}
