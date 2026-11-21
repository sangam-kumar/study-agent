import { test } from "node:test";
import assert from "node:assert/strict";
import { answerQuestion, statusSummary } from "../src/answers.ts";
import { recordEvent, renderSleep } from "../src/day.ts";
import { renderProteinDay } from "../src/fitness.ts";
import { applyOp } from "../src/ops.ts";
import { insertReminder } from "../src/reminders.ts";
import { istWallToMs } from "../src/time.ts";
import { migratedDb } from "./helpers.ts";

const DAY = "2026-11-10"; // Tuesday
const NOW = istWallToMs(DAY, "15:00");
const now = () => new Date(NOW);
const set = { weight_kg: 20, reps: 10, duration_s: null, rest_s: null, kind: "working" as const, bw: false, notes: null, incomplete: false };

test("status on an empty day is honest, not a placeholder", () => {
  const out = answerQuestion(migratedDb(), "status", "day", DAY, NOW);
  assert.match(out, /Plan: nothing planned\./);
  assert.match(out, /Training: nothing logged yet\./);
  assert.match(out, /Protein 0 g \(aim 90–120\)/);
  assert.match(out, /0 open reminders/);
});

test("status reflects the plan, a lift, a run, protein and reminders", () => {
  const db = migratedDb();
  applyOp(db, { type: "add_item", date: DAY, lane: "fitness", title: "Gym: Chest / Triceps" }, { now });
  applyOp(db, { type: "add_item", date: DAY, lane: "study", title: "DSA" }, { now });
  applyOp(db, { type: "set_item_status", item_id: db.all<{ id: number }>("SELECT id FROM plan_item WHERE title = 'DSA'")[0].id, status: "done" }, { now });
  applyOp(db, { type: "log_workout", date: DAY, mode: "append", exercises: [{ name: "Flat Dumbbell Bench Press", sets: [set, set] }] }, { now });
  applyOp(db, { type: "log_activity", date: DAY, kind: "run", distance_km: 3, duration_min: 20 }, { now });
  applyOp(db, { type: "log_metric", date: DAY, metric: "protein_g", value: 52, mode: "add", label: "whey" }, { now });
  insertReminder(db, { text: "call the bank", dueMs: NOW + 3_600_000 }, NOW);

  const out = statusSummary(db, DAY, NOW);
  assert.match(out, /Plan: 2\/2 done/);
  assert.match(out, /Training: .*\(1 exercise\) \+ run 3 km 20 min/);
  assert.match(out, /Protein 52 g/);
  assert.match(out, /1 open reminder \(\/reminders\)/);
});

test("gym: the day's session, 'nothing logged' when there is none, and the week on request", () => {
  const db = migratedDb();
  assert.match(answerQuestion(db, "gym", "day", DAY, NOW), /No workout logged for/);
  applyOp(db, { type: "log_workout", date: DAY, mode: "append", exercises: [{ name: "Flat Dumbbell Bench Press", sets: [set] }] }, { now });
  assert.match(answerQuestion(db, "gym", "day", DAY, NOW), /Flat Dumbbell Bench Press/);
  assert.match(answerQuestion(db, "gym", "week", DAY, NOW), /This week/);
});

test("protein: entries against the band, in words", () => {
  const db = migratedDb();
  assert.match(renderProteinDay(db, DAY), /Protein .*: 0 g<\/b> \(aim 90–120, nothing logged\)\nNothing yet\./);
  applyOp(db, { type: "log_metric", date: DAY, metric: "protein_g", value: 26, mode: "add", label: "whey" }, { now });
  const out = answerQuestion(db, "protein", "day", DAY, NOW);
  assert.match(out, /26 g<\/b> \(aim 90–120, 64 g to the minimum\)\n• whey \+26/);
});

test("sleep: nights when there are pairs, bedtimes when only those exist, how-to when nothing", () => {
  const db = migratedDb();
  assert.match(renderSleep(db, DAY), /No nights recorded yet\. Say <b>good night<\/b>/);

  recordEvent(db, "bed", "2026-11-08", {}, istWallToMs("2026-11-08", "22:40"));
  recordEvent(db, "bed", "2026-11-09", {}, istWallToMs("2026-11-09", "23:10"));
  const beds = renderSleep(db, DAY);
  assert.match(beds, /Bedtimes noted: .*22:40.*23:10\.\nSay <b>up<\/b> when you wake/);

  recordEvent(db, "wake", "2026-11-09", { trigger: "wake_word" }, istWallToMs("2026-11-09", "06:40"));
  const nights = renderSleep(db, DAY);
  assert.match(nights, /Last 7 days<\/b>\n• Mon 9 Nov — 8 h\n/);
  assert.match(nights, /Average 8 h over 1 night$/);
});

test("reminders and plan questions reuse the command renderers", () => {
  const db = migratedDb();
  assert.match(answerQuestion(db, "reminders", "day", DAY, NOW), /No reminders/);
  insertReminder(db, { text: "call the bank", dueMs: NOW + 3_600_000 }, NOW);
  assert.match(answerQuestion(db, "reminders", "day", DAY, NOW), /call the bank/);
  assert.equal(typeof answerQuestion(db, "plan", "day", DAY, NOW), "string");
  assert.match(answerQuestion(db, "week", "week", DAY, NOW), /Week of/);
});
