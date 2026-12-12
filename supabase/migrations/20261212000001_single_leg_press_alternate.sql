-- Single-Leg Leg Press as an alternate to Bulgarian Split Squat on leg day.
--
-- Deliberately NOT sharing Bulgarian's movement_id: the two are loaded on
-- completely different scales (55 lb per hand of dumbbell vs plates on a sled),
-- so a shared movement would carry one's weight onto the other. Alternates
-- track their own progression, the same way DB Curls and EZ Bar Curls do.

insert into exercise_templates (
  id, workout_template_id, name, position, rpe_target, notes, superset_group,
  is_optional, warmup_rule, warmup_percentages, warmup_reps,
  working_set_count, working_set_type, working_rep_target, backoff_set_count,
  weight_increment, rounding_increment, bar_type, is_alternate_only, movement_id
) values (
  '4ce3f530-8b19-49d9-bd8d-1fd02f0d437e',
  '4b5ab9f8-2515-40e2-aa5c-1e6253f50de4',   -- Gym · Legs
  'Single-Leg Leg Press',
  999,                                       -- alternates sit out of the order
  8,
  'Plate weight only — do not count the sled. One leg at a time, same weight both sides.',
  'bss_abs',
  false,
  'percentage_of_top_set',
  ARRAY[0.5]::real[],
  ARRAY[10]::integer[],
  2, 'straight_sets', '8-10', 0,
  10, 10,                                    -- 10 lb total = one 5 per side
  'none',
  true,
  null
)
on conflict (id) do nothing;

update exercise_templates
   set alternate_exercise_id = '4ce3f530-8b19-49d9-bd8d-1fd02f0d437e'
 where id = '1fdf556a-9e88-415a-a9a7-45fd93b20839';   -- Bulgarian Split Squat
