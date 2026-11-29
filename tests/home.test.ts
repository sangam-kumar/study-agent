import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOp, undoLast } from "../src/ops.ts";
import { ensureDraft, loadDayRow, loadItems, renderEvening, renderMorning } from "../src/day.ts";
import { draftDay } from "../src/plan.ts";
import { daysSinceTrained, findPreset, homeRoutine, isHome, proteinPresets, suggestSplit } from "../src/fitness.ts";
import { findExercise } from "../src/exercises.ts";
import { loadConfigSeed } from "../src/seed-config.ts";
import { istWallToMs } from "../src/time.ts";
import { migratedDb } from "./helpers.ts";

// Home mode: Mon 30 Nov to Fri 25 Dec 2026 (weekdays in Guntur, weekends back home resting).
const MON = "2026-11-30", TUE = "2026-12-01", WED = "2026-12-02", SAT = "2026-12-05", AFTER = "2026-12-28";
const at = (date: string, hhmm: string) => istWallToMs(date, hhmm);
const now = () => new Date(at(MON, "08:00"));
const bw = { weight_kg: null, reps: 12, duration_s: null, rest_s: null, kind: "working" as const, bw: true, notes: null, incomplete: false };

function world(home = true) {
  const db = migratedDb();
  loadConfigSeed(db, {
    config: { gym_wake_by: "07:00" },
    targets: [{ lane: "fitness", metric: "lift_sessions", period: "week", floor: 2, goal: 3 }],
    pattern: [
      { weekday: 0, kind: "GYM" }, { weekday: 1, kind: "MOBILITY", note: "lower mobility" }, { weekday: 2, kind: "GYM" },
      { weekday: 3, kind: "REST" }, { weekday: 4, kind: "GYM" }, { weekday: 5, kind: "MOBILITY" }, { weekday: 6, kind: "REST" },
    ],
    rotation: [
      { lane: "fitness", ordinal: 1, label: "Chest / Triceps" },
      { lane: "fitness", ordinal: 2, label: "Back / Biceps" },
      { lane: "fitness", ordinal: 3, label: "Legs / Shoulders" },
    ],
  }, now);
  if (home) {
    applyOp(db, { type: "set_config", key: "fitness.home_from", value: MON }, { now });
    applyOp(db, { type: "set_config", key: "fitness.home_until", value: "2026-12-25" }, { now });
  }
  return db;
}
const fitness = (db: ReturnType<typeof world>, d: string) => loadItems(db, d).filter((i) => i.lane === "fitness");

test("home window: inside, outside, and off when until is not a date", () => {
  const db = world();
  assert.equal(isHome(db, MON), true);
  assert.equal(isHome(db, "2026-12-25"), true);
  assert.equal(isHome(db, "2026-11-29"), false, "before it started");
  assert.equal(isHome(db, AFTER), false, "after it ended");
  applyOp(db, { type: "set_config", key: "fitness.home_until", value: "off" }, { now });
  assert.equal(isHome(db, MON), false);
});

test("a home lift day: Home title, short, no early wake, same split ref", () => {
  const db = world();
  ensureDraft(db, MON, at(MON, "07:00"));
  const [gym] = fitness(db, MON);
  assert.equal(gym.title, "Home: Chest / Triceps");
  assert.equal(gym.est_min, 40);
  assert.equal(gym.ref, "rotation:fitness:1");
  assert.equal(loadDayRow(db, MON)!.wake_by, null);
});

test("weekends in home mode are rest, even with the week's floor at risk", () => {
  const db = world();
  ensureDraft(db, SAT, at(SAT, "08:00"));
  assert.deepEqual(fitness(db, SAT), []);
});

test("weekday mobility stays; after the window the gym is back", () => {
  const db = world();
  ensureDraft(db, TUE, at(TUE, "07:00"));
  assert.deepEqual(fitness(db, TUE).map((i) => i.title), ["Mobility (lower)"]);
  ensureDraft(db, AFTER, at(AFTER, "07:00"));
  assert.match(fitness(db, AFTER)[0].title, /^Gym: /);
  assert.equal(loadDayRow(db, AFTER)!.wake_by, "07:00");
});

test("the morning message carries the routine for the split; a gym day does not", () => {
  const db = world();
  ensureDraft(db, MON, at(MON, "07:00"));
  const m = renderMorning(db, MON);
  assert.match(m, /Bodyweight: Chest \/ Triceps/);
  assert.match(m, /Chair dip 3×10–15/);
  assert.match(m, /"done with workout"/);
  const gymDb = world(false);
  ensureDraft(gymDb, MON, at(MON, "07:00"));
  assert.doesNotMatch(renderMorning(gymDb, MON), /Bodyweight/);
});

test("routines by split", () => {
  assert.ok(homeRoutine("Back / Biceps").some((l) => l.startsWith("Table row")));
  assert.ok(homeRoutine("Legs / Shoulders").some((l) => l.startsWith("Pike push-up")));
  assert.ok(homeRoutine("Something else").length > 0);
});

test("bodyweight exercises resolve with muscle groups, so coverage moves on", () => {
  const db = world();
  for (const [typed, name, group] of [
    ["pushups", "Push-up", "chest"], ["chair dips", "Chair Dip", "triceps"], ["table rows", "Table Row", "back"],
    ["backpack curls", "Backpack Curl", "biceps"], ["split squats", "Bulgarian Split Squat", "legs"], ["pike push ups", "Pike Push-up", "shoulders"],
  ] as const) {
    const e = findExercise(db, typed);
    assert.deepEqual([e?.canonical_name, e?.muscle_group], [name, group], typed);
  }
  ensureDraft(db, MON, at(MON, "07:00"));
  applyOp(db, { type: "log_workout", date: MON, mode: "append", exercises: [{ name: "pushups", sets: [bw] }, { name: "chair dips", sets: [bw] }] }, { now });
  assert.equal(fitness(db, MON)[0].status, "done", "logging sets completes the home item");
  assert.equal(fitness(db, MON)[0].title, "Home: Chest / Triceps");
  assert.equal(daysSinceTrained(db, WED).chest, 2);
  assert.equal(suggestSplit(db, WED)?.label, "Back / Biceps");
});

test("set_gym_focus inside the window keeps the Home title", () => {
  const db = world();
  ensureDraft(db, MON, at(MON, "07:00"));
  applyOp(db, { type: "set_gym_focus", date: MON, focus: "Legs", activity: "lift", groups: ["legs"] }, { now });
  assert.equal(fitness(db, MON)[0].title, "Home: Legs");
});

test("egg is a default preset, and stored presets keep their own values", () => {
  const db = world();
  assert.equal(proteinPresets(db).egg, 6);
  applyOp(db, { type: "set_config", key: "protein.presets", value: JSON.stringify({ whey: 30 }) }, { now });
  const p = proteinPresets(db);
  assert.deepEqual([p.whey, p.egg, p["soy chunks"]], [30, 6, 50]);
  assert.equal(findPreset(p, "boiled eggs")?.name, "egg");
});

test("the evening protein prompt mentions eggs", () => {
  const db = world();
  assert.match(renderEvening(db, MON, at(MON, "21:30")), /<b>2 eggs<\/b>/);
});

test("undo of the until setting ends home mode", () => {
  const db = world();
  undoLast(db, { now });
  assert.equal(isHome(db, MON), false);
});

test("plan.ts: home is optional and off by default", () => {
  const base = {
    date: MON, weekday: 0, kind: "GYM" as const, patternNote: null, place: "REMOTE" as const, overrides: [], gymWakeBy: "07:00",
    rotation: { ordinal: 1, label: "Chest / Triceps" }, liftsDone: 0, liftFloor: 2, gymSlotsLeft: 2, next: {}, dayNumber: 0, reading: null,
  };
  assert.equal(draftDay(base).items[0].title, "Gym: Chest / Triceps");
  assert.equal(draftDay({ ...base, home: true }).items[0].title, "Home: Chest / Triceps");
});
