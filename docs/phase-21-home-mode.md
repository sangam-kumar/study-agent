# Phase 21: Home mode (bodyweight, no gym) — Implementation Guide

> **Goal:** for a stretch with no gym (Guntur, Mon 30 Nov – Fri 25 Dec 2026: weekdays away, weekends back home resting), the plan keeps the lift days, but as bodyweight workouts at home. The morning message carries the routine, and protein leans on whey, eggs and soy chunks.
>
> **No debt:** same splits, same coverage, same `rotation:fitness:N` refs. When the window ends the gym simply comes back; nothing is owed.

## 1. Switch

* Config `fitness.home_from` and `fitness.home_until` (ISO dates). Any `until` that is not a date (`off`) means off.
* `/home 2026-12-25` sets from = today and until = the date; `/home off` ends it; `/home` shows it. `/undo` right after `/home <date>` ends it.
* Today and tomorrow are re-drafted when they are still drafts. Locked days are left alone.

## 2. Planner (`draftDay`, `PlanInput.home`)

| Day in the window | Draft |
|---|---|
| Pattern GYM (Mon/Wed/Fri) | `Home: <split>`, ~40 min, **no wake_by** (fits any time, so no bedtime line) |
| Weekday MOBILITY / REST | unchanged |
| Sat / Sun | REST, and the "lift moved here to keep the floor" upgrade never fires |

`TRAVEL` still means no fitness at all. Home mode is not an override.

## 3. Morning routine card

Under an open `Home:` item, `renderMorning` adds the bodyweight routine for the split (`homeRoutine`):

* **Chest / Triceps:** push-up, decline push-up, chair dip, diamond push-up, plank
* **Back / Biceps:** table row, towel row, backpack row, backpack curl, hollow hold
* **Legs / Shoulders:** Bulgarian split squat, single-leg RDL, glute bridge, pike push-up, calf raise

The morning tip says `"done with workout"` for a home item.

## 4. Catalog

Thirteen bodyweight entries, each with its muscle group, so logging them moves coverage: Decline Push-up, Diamond Push-up, Chair Dip, Pike Push-up, Table Row, Towel Row, Backpack Row, Backpack Curl, Bodyweight Squat, Bulgarian Split Squat, Single-leg RDL, Glute Bridge, Hollow Hold. **Migration 13** runs `ensureCatalog` so a live database gets them (no schema change).

Titles written when sets or a focus are logged (`completeLift`, `set_gym_focus`) use `liftTitle`: `Home:` inside the window, `Gym:` outside.

## 5. Protein

* `egg` = 6 g is a default preset. Stored presets now sit **over** the defaults, so a default added later appears without touching what you changed (`whey is 30 g now` still wins).
* The evening prompt below the floor: `Add with e.g. whey, 2 eggs or protein 26.`

## 6. Not done

* Natural-language switching ("I'm in Guntur till Christmas") goes through the model as a note, not home mode. Use `/home`.
* A full-body option (instead of the three splits) would need its own coverage rule. The splits work as they are.

## 7. Validation

```
npm run typecheck && npm run typecheck:tests && npm test   # tests/home.test.ts
```

After deploy: `/home 2026-12-25` → tomorrow's draft shows `Home: <split>` with no wake time; the morning message lists the routine; `pushups 15 12 10` completes it; Saturday has no fitness item; `2 eggs` → +12 g; `/home off` → `Gym:` from the next draft.
