import { test } from "node:test";
import assert from "node:assert/strict";
import { daysSinceTrained, suggestSplit } from "../src/fitness.ts";
import { applyOp } from "../src/ops.ts";
import { gatherPlanInput } from "../src/day.ts";
import { migratedDb } from "./helpers.ts";

const now = () => new Date("2026-11-16T05:00:00Z");
const set = { weight_kg: 20, reps: 10, duration_s: null, rest_s: null, kind: "working" as const, bw: false, notes: null, incomplete: false };

function world() {
  const db = migratedDb();
  for (const [i, label] of ["Chest / Triceps", "Back / Biceps", "Legs / Shoulders"].entries()) {
    db.run("INSERT INTO rotation (lane, ordinal, label) VALUES ('fitness', ?, ?)", i + 1, label);
  }
  return db;
}
const lift = (db: ReturnType<typeof world>, date: string, ...names: string[]) =>
  applyOp(db, { type: "log_workout", date, mode: "append", exercises: names.map((name) => ({ name, sets: [set] })) }, { now });

const CHEST = "Flat Dumbbell Bench Press", TRI = "Double Arm Extension", BACK = "Chest Supported Dumbbell Row", BI = "Alternate Dumbbell Curl";
const LEGS = "Calf Raise", SHO = "Dumbbell Shoulder Press";

test("nothing trained yet: the first split, whatever day it is", () => {
  const db = world();
  const first = suggestSplit(db, "2026-11-16");
  assert.deepEqual([first?.ordinal, first?.label], [1, "Chest / Triceps"]);
  assert.deepEqual(daysSinceTrained(db, "2026-11-16"), {});
});

test("the most overdue groups win: after chest and triceps, back and biceps; after those, legs and shoulders", () => {
  const db = world();
  lift(db, "2026-11-09", CHEST, TRI);
  assert.equal(suggestSplit(db, "2026-11-11")?.label, "Back / Biceps");
  lift(db, "2026-11-11", BACK, BI);
  assert.equal(suggestSplit(db, "2026-11-13")?.label, "Legs / Shoulders");
});

test("a trainer's swap needs no repair: legs first, then the rest follow from what is left", () => {
  const db = world();
  lift(db, "2026-11-09", LEGS, SHO); // trainer said legs and shoulders, though chest was due
  assert.deepEqual(daysSinceTrained(db, "2026-11-11"), { legs: 2, shoulders: 2 });
  assert.equal(suggestSplit(db, "2026-11-11")?.label, "Chest / Triceps", "never trained beats trained 2 days ago");
});

test("a long break is not a debt: weeks later the same longest-ago split is simply offered", () => {
  const db = world();
  lift(db, "2026-10-05", CHEST, TRI);
  lift(db, "2026-10-07", BACK, BI);
  lift(db, "2026-10-09", LEGS, SHO);
  // five weeks of nothing, then plan a day: chest/triceps went longest untrained
  assert.equal(suggestSplit(db, "2026-11-16")?.label, "Chest / Triceps");
  assert.equal(gatherPlanInput(db, "2026-11-16").rotation?.label, "Chest / Triceps");
});

test("done with gym and no sets still counts the planned split as trained", () => {
  const db = world();
  const day = "2026-11-09";
  applyOp(db, { type: "add_item", date: day, lane: "fitness", title: "Gym: Chest / Triceps", ref: "rotation:fitness:1" }, { now });
  const id = db.all<{ id: number }>("SELECT id FROM plan_item WHERE date = ?", day)[0].id;
  applyOp(db, { type: "set_item_status", item_id: id, status: "done" }, { now });
  assert.deepEqual(daysSinceTrained(db, "2026-11-11"), { chest: 2, triceps: 2 });
  assert.equal(suggestSplit(db, "2026-11-11")?.label, "Back / Biceps");
});

test("a mobility session or a day being planned does not count as lifting", () => {
  const db = world();
  lift(db, "2026-11-16", CHEST); // same day as the one being planned
  assert.deepEqual(daysSinceTrained(db, "2026-11-16"), {}, "only days before the planned date count");
  assert.equal(suggestSplit(db, "2026-11-16")?.label, "Chest / Triceps");
});

// ------------------------------------------------------------------ activities (18.2)

import { describeActivity, renderGymWeek, weekFitness } from "../src/fitness.ts";
import { loadItems } from "../src/day.ts";
import { undoLast } from "../src/ops.ts";

test("describeActivity: distance, time and pace only when they are known", () => {
  assert.equal(describeActivity("run", 5, 32), "Run 5 km in 32 min (6:24/km)");
  assert.equal(describeActivity("run", 5.04, null), "Run 5 km");
  assert.equal(describeActivity("run", null, 20), "Run 20 min");
  assert.equal(describeActivity("run", null, null), "Run");
  assert.equal(describeActivity("crossfit", null, 55), "CrossFit 55 min");
});

test("a run completes the day's open gym item, renames it, and does not count the split as trained", () => {
  const db = world();
  const day = "2026-11-10";
  applyOp(db, { type: "add_item", date: day, lane: "fitness", title: "Gym: Chest / Triceps", ref: "rotation:fitness:1" }, { now });
  const r = applyOp(db, { type: "log_activity", date: day, kind: "run", distance_km: 5, duration_min: 32 }, { now });
  assert.equal(r.summary, "Run 5 km in 32 min (6:24/km)");
  const items = loadItems(db, day).filter((i) => i.lane === "fitness");
  assert.deepEqual(items.map((i) => [i.title, i.status]), [["Run 5 km in 32 min (6:24/km)", "done"]]);
  assert.equal(suggestSplit(db, "2026-11-12")?.label, "Chest / Triceps", "a run does not make chest recent");

  undoLast(db);
  const back = loadItems(db, day).filter((i) => i.lane === "fitness");
  assert.deepEqual(back.map((i) => [i.title, i.status]), [["Gym: Chest / Triceps", "planned"]]);
  assert.equal(db.all("SELECT 1 FROM activity_log").length, 0);
});

test("with no gym item a done one is added; a second activity the same day adds nothing more to the plan", () => {
  const db = world();
  const day = "2026-11-10";
  applyOp(db, { type: "log_activity", date: day, kind: "crossfit", duration_min: 55 }, { now });
  applyOp(db, { type: "log_activity", date: day, kind: "run", distance_km: 3 }, { now });
  assert.deepEqual(loadItems(db, day).filter((i) => i.lane === "fitness").map((i) => i.title), ["CrossFit 55 min"]);
  assert.equal(db.all("SELECT 1 FROM activity_log WHERE date = ?", day).length, 2, "both are recorded");
});

test("a run and a lift on the same day both count; the week shows runs and CrossFit", () => {
  const db = world();
  lift(db, "2026-11-10", CHEST, TRI);
  applyOp(db, { type: "log_activity", date: "2026-11-10", kind: "run", distance_km: 5, duration_min: 30 }, { now });
  applyOp(db, { type: "log_activity", date: "2026-11-12", kind: "run", distance_km: 3.5 }, { now });
  applyOp(db, { type: "log_activity", date: "2026-11-14", kind: "crossfit", duration_min: 60 }, { now });
  const w = weekFitness(db, "2026-11-15");
  assert.deepEqual([w.runs, w.runKm, w.crossfit], [2, 8.5, 1]);
  assert.match(renderGymWeek(db, "2026-11-15"), /Runs: <b>2<\/b> \(8\.5 km\) · CrossFit: <b>1<\/b>/);
});

test("log_activity rejects nonsense", () => {
  const db = world();
  assert.throws(() => applyOp(db, { type: "log_activity", date: "2026-11-10", kind: "swim" as "run" }, { now }));
  assert.throws(() => applyOp(db, { type: "log_activity", date: "2026-11-10", kind: "run", distance_km: 999 }, { now }));
});

// ------------------------------------------------------------------ focus (18.3)

test("the trainer changes today: the open gym item is retitled, and logging sets completes that same item", () => {
  const db = world();
  const day = "2026-11-10";
  applyOp(db, { type: "add_item", date: day, lane: "fitness", title: "Gym: Chest / Triceps", ref: "rotation:fitness:1" }, { now });
  const r = applyOp(db, { type: "set_gym_focus", date: day, focus: "Legs / Shoulders", activity: "lift", groups: ["legs", "shoulders"] }, { now });
  assert.match(r.summary, /: Gym: Legs \/ Shoulders$/);
  const [item] = loadItems(db, day).filter((i) => i.lane === "fitness");
  assert.deepEqual([item.title, item.ref, item.status], ["Gym: Legs / Shoulders", "rotation:fitness:3", "planned"]);

  lift(db, day, LEGS, SHO);
  const after = loadItems(db, day).filter((i) => i.lane === "fitness");
  assert.equal(after.length, 1, "no second item is added");
  assert.deepEqual([after[0].title, after[0].status], ["Gym: Legs / Shoulders", "done"]);
  assert.equal(suggestSplit(db, "2026-11-12")?.label, "Chest / Triceps", "tomorrow follows what was trained");

  undoLast(db); // the log
  undoLast(db); // the focus
  const back = loadItems(db, day).filter((i) => i.lane === "fitness");
  assert.deepEqual([back[0].title, back[0].ref], ["Gym: Chest / Triceps", "rotation:fitness:1"]);
});

test("'biceps only' maps to the split with biceps; a focus with no groups falls back to the coverage suggestion", () => {
  const db = world();
  applyOp(db, { type: "set_gym_focus", date: "2026-11-10", focus: "Biceps", activity: "lift", groups: ["biceps"] }, { now });
  assert.equal(loadItems(db, "2026-11-10").find((i) => i.lane === "fitness")?.ref, "rotation:fitness:2");
  lift(db, "2026-11-09", CHEST, TRI);
  applyOp(db, { type: "set_gym_focus", date: "2026-11-11", focus: "Whatever the trainer says", activity: "lift" }, { now });
  assert.equal(loadItems(db, "2026-11-11").find((i) => i.lane === "fitness")?.ref, "rotation:fitness:2", "chest/triceps were just trained");
});

test("a planned run: added when there is no item, completed by the activity log, not counted as a split", () => {
  const db = world();
  const day = "2026-11-11";
  applyOp(db, { type: "set_gym_focus", date: day, focus: "5 km run", activity: "run" }, { now });
  const [planned] = loadItems(db, day).filter((i) => i.lane === "fitness");
  assert.deepEqual([planned.title, planned.ref, planned.status], ["5 km run", "activity:run", "planned"]);
  applyOp(db, { type: "log_activity", date: day, kind: "run", distance_km: 5, duration_min: 30 }, { now });
  const done = loadItems(db, day).filter((i) => i.lane === "fitness");
  assert.deepEqual(done.map((i) => [i.title, i.status]), [["Run 5 km in 30 min (6:00/km)", "done"]]);
});

test("set_gym_focus rejects an unknown activity and an empty focus", () => {
  const db = world();
  assert.throws(() => applyOp(db, { type: "set_gym_focus", date: "2026-11-10", focus: "x", activity: "swim" as "lift" }, { now }));
  assert.throws(() => applyOp(db, { type: "set_gym_focus", date: "2026-11-10", focus: "", activity: "lift" }, { now }));
});
