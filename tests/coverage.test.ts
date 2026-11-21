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
