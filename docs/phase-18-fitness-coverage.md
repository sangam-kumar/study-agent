# Phase 18: Fitness coverage model — Implementation Guide

> **Goal:** the plan stops pretending the gym is a fixed rotation. What you actually trained decides what is suggested next; runs and CrossFit count; a trainer's change on the day is just the day's session; and a day with no gym planned is answered honestly instead of "couldn't find gym in the plan".
>
> **Source:** `docs/backlog.md` — **F1–F5**. Decisions there: jog and CrossFit count as the gym/fitness slot; the weekly shape (Mon–Wed distinct groups, Thu–Fri repeat, Sat CrossFit, legs about once a week) is a **soft default, never an obligation**.
>
> **No debt, ever.** A missed week, a break or a trainer swap must not create anything owed. Suggestions are recomputed from what happened; skipped days leave no trace in the future plan. This is also what lets the missed days be seeded later (`importGymLog`) without any special case: more history just makes the suggestion better.

## 1. What goes wrong today

| You did | What happened | Cause |
|---|---|---|
| Ran 5 km, then did biceps only on the trainer's orders | The planned "Chest / Triceps" stayed open and kept being asked about | The plan item is tied to a fixed rotation pointer; only a log that matches that split completes it |
| Trained Legs on a day the rotation said Chest | The rotation pointer moves on regardless of what was trained | `rotation.fitness` advances when *any* gym item is completed |
| Said "skipping the gym today" on a rest day | "couldn't find gym in the plan" | No gym item exists; nothing says so kindly |
| Said "today's workout: legs/shoulders" | Only a chat reply; the plan still said Chest | No way to say what today is |
| Ran | Nowhere to put it | Sessions are `lift` or `mobility`; sets are weight × reps |

## 2. Coverage replaces the pointer (F2)

* `suggestSplit(db, date)` picks one of the existing `rotation` rows (Chest / Triceps, Back / Biceps, Legs / Shoulders). For each split, take its muscle groups; the score is the **sum of days since each group was last trained** (never trained counts as 21 days, capped). The highest score wins; ties go to the lower ordinal.
* "Trained" means a **lift session** with at least one exercise in that group (catalog `muscle_group`), on a date before the one being planned. Imported history counts the same as chat logs.
* Legs about once a week falls out of the score; nothing special is coded.
* `gatherPlanInput` uses this instead of `config rotation.fitness`. The plan item keeps its `ref` (`rotation:fitness:<ordinal>`) so existing code that reads it keeps working; the config pointer is no longer read.
* Tomorrow's draft is recomputed after a log (the hook already exists), so "trainer said biceps only" changes tomorrow's suggestion on its own.

## 3. Activities: runs and CrossFit (F3, F1)

* New table `activity_log (id, date, kind 'run'|'crossfit', distance_km, duration_min, notes, ts)`. Several per day are allowed ("run, then lift").
* New op `log_activity` (undoable) and a new model intent `activity` (`kind`, `distance_km`, `duration_min`, `date`, `notes`). The model reports what was said; code stores it.
* **Any logged activity completes the day's fitness slot** (F1): the day's open gym item is marked done and retitled to what happened ("Run 5 km"); with no gym item, a done item is added so the week counts it. Nothing is owed afterwards and nothing asks again.
* Activities do **not** change muscle-group coverage (a run does not make chest "recent").
* `/gym` and the weekly summary show runs (count and km) and CrossFit sessions beside lifts and mobility.
* Reply: `✅ Run 5 km in 32 min` (pace only when both numbers are given).

## 4. Saying what today is (F4)

* New model intent `workout_plan`: what you are about to train or were told to train, with no sets yet — "today's workout: legs and shoulders", "trainer says biceps only", "doing a 5 km run". Fields: `focus` (short text), `activity` (`lift` | `run` | `crossfit` | `mobility`), `date` (optional, today by default).
* New op `set_gym_focus` (undoable): retitles the day's open fitness item to the focus (`Gym: Biceps`), or adds one when there is none. If the focus names a known split, its `ref` is set so tomorrow's coverage is unaffected by wording.
* This replaces the chat-only acknowledgement added earlier. Coverage itself still comes only from what is **logged**: announcing is a heads-up, logging is the record.

## 5. A day with no gym (F5)

* The `plan` intent can now carry the lane it means (`fitness`, `study`, `reading`, `personal`) for done / skip / move. When no item is found and the lane is fitness (or the word is a known fitness word), the reply is:
  > No gym is planned for Tue 17 Nov (rest day in your pattern). Send the sets whenever you train and I'll log it as an unplanned session.
* Nothing is changed and nothing goes to the inbox.

## 6. Sub-steps

Each ends with typecheck, test typecheck and tests green, and its own commit.

- [x] **18.1 Coverage.** `lastTrained`, `suggestSplit`, `gatherPlanInput` switched; tests (never trained, legs overdue, trainer swap, imported history, ties).
- [x] **18.2 Activities.** Migration 11 `activity_log`, `log_activity` op, `activity` intent, completes the day's slot, `/gym` and weekly lines; tests and live-check.
- [x] **18.3 Focus.** `workout_plan` intent and `set_gym_focus`; replaces the announce chat rule; tests and live-check.
- [x] **18.4 No-gym day.** `lane` on done / skip / move, friendly reply; tests and live-check.
- [x] **18.5 Docs.** `/help`, this doc, plan, backlog (F1–F5).

## 7. Not in this phase

* **Seeding the missed days** (waiting on you) and **planning the coming weeks** (open): nothing here blocks either. A break is already expressible (`travelling`, `sick`, `out` overrides; "skip gym"), and nothing builds a debt.
* **The weekly template** (Mon/Wed/Fri gym, Tue/Sat mobility in `seed/config.json`) is not changed here. It is data, not code; adjust it when the real week is clear.
* **Activity trends** (pace, progression): F7, later.

## 8. Validation

```
npm run typecheck && npm run typecheck:tests && npm test
npm run live-check -- --only activity,workout_plan,plan
```

After deploy: "5 km run in 32 minutes" → logged and the gym item done; "trainer says biceps only today" → today's item becomes Gym: Biceps; log biceps sets → tomorrow's suggestion is not Back / Biceps; "skipping the gym today" on a rest day → the kind reply; `/gym` shows the run.

## 9. Where the build differs

* **Coverage also counts a ticked gym item with no sets.** "Done with gym" (no log) means the planned split was trained that day, so the next suggestion moves on, as the old pointer did. A session with sets always wins over the item.
* **A run or CrossFit replaces the item's split ref** (`activity:run`) so the split that was planned is never counted as trained.
* **`workout_plan` carries muscle groups, not text.** The model returns `groups` (chest, triceps, back, biceps, shoulders, legs, core); code maps them to a split. A focus with no groups falls back to the coverage suggestion. A lift item always keeps a `rotation:fitness:N` ref so that logging sets finds and completes the same item (no duplicate).
* **"Skip the gym" with the word gym** still matches any fitness item (the existing lane-word rule), so on a mobility day it skips the Mobility item. The new kind reply is for words that match nothing ("skip the run") and for a day with no fitness item at all.
* **Views:** `activities` (Phase 15 registry). **Reset:** `activity_log` clears with `workouts`.
* **Verified live (Gemini flash-lite):** 5 km run, crossfit, a jog, miles → km and "yesterday"; "today's workout: legs/shoulders", "trainer says biceps only", a 5 km run, "tomorrow is crossfit"; skipping the gym on a no-gym day; "done with gym" unchanged.
* **Not done on purpose:** the weekly template in `seed/config.json`, seeding the missed days, and the plan for the coming weeks (waiting on you).

