import { test } from "node:test";
import assert from "node:assert/strict";
import { todayData, weekData } from "../src/dashboard/data.ts";
import { lockDay, recordEvent } from "../src/day.ts";
import { applyOp } from "../src/ops.ts";
import { insertReminder } from "../src/reminders.ts";
import { loadStudySeed } from "../src/seed.ts";
import { istWallToMs } from "../src/time.ts";
import { migratedDb } from "./helpers.ts";

const DAY = "2026-11-10"; // Tuesday; the week is Mon 9 to Sun 15 Nov
const NOW = istWallToMs(DAY, "15:00");
const now = () => new Date(NOW);
const set = { weight_kg: 20, reps: 10, duration_s: null, rest_s: null, kind: "working" as const, bw: false, notes: null, incomplete: false };

function world() {
  const db = migratedDb();
  for (const [i, label] of ["Chest / Triceps", "Back / Biceps", "Legs / Shoulders"].entries()) {
    db.run("INSERT INTO rotation (lane, ordinal, label) VALUES ('fitness', ?, ?)", i + 1, label);
  }
  applyOp(db, { type: "add_item", date: DAY, lane: "fitness", title: "Gym: Chest / Triceps" }, { now });
  applyOp(db, { type: "add_item", date: DAY, lane: "study", title: "DSA: Two Sum" }, { now });
  applyOp(db, { type: "set_item_status", item_id: db.all<{ id: number }>("SELECT id FROM plan_item WHERE lane = 'study'")[0].id, status: "done" }, { now });
  applyOp(db, { type: "log_workout", date: "2026-11-09", mode: "append", exercises: [{ name: "Flat Dumbbell Bench Press", sets: [set, set, set] }] }, { now });
  applyOp(db, { type: "log_activity", date: DAY, kind: "run", distance_km: 5, duration_min: 30 }, { now });
  applyOp(db, { type: "log_metric", date: DAY, metric: "protein_g", value: 26, mode: "add", label: "whey" }, { now });
  applyOp(db, { type: "log_metric", date: "2026-11-09", metric: "protein_g", value: 100, mode: "set" }, { now });
  insertReminder(db, { text: "call the bank", dueMs: NOW + 3_600_000 }, NOW);
  insertReminder(db, { text: "buy cement", dueDate: "2026-11-08" }, NOW);
  lockDay(db, DAY, "user", NOW);
  return db;
}

test("today: plan, protein against the band, training, reminders and tasks", () => {
  const t = todayData(world(), DAY);
  assert.equal(t.label, "Tue 10 Nov");
  assert.equal(t.locked, true);
  // Locking re-drafted the day and the planner added a suggestion; what was actually done is what matters here.
  assert.deepEqual(t.plan.filter((i) => i.status === "done").map((i) => [i.title, i.lane]).sort(), [["DSA: Two Sum", "study"], ["Run 5 km in 30 min (6:00/km)", "fitness"]].sort());
  assert.deepEqual([t.protein.total, t.protein.floor, t.protein.ceiling], [26, 90, 120]);
  assert.deepEqual(t.protein.entries, [{ label: "whey", grams: 26 }]);
  assert.equal(t.training.session, null, "no lift today");
  assert.deepEqual(t.training.activities.map((a) => [a.kind, a.distance_km, a.duration_min]), [["run", 5, 30]]);
  assert.deepEqual(t.reminders.upcoming.map((r) => r.text), ["call the bank"]);
  assert.deepEqual(t.reminders.tasks.map((r) => [r.text, r.overdue]), [["buy cement", true]]);
  assert.equal(t.sleep, null);
});

test("today with a lift shows exercises with set counts, and last night's sleep when known", () => {
  const db = world();
  recordEvent(db, "bed", "2026-11-09", {}, istWallToMs("2026-11-09", "23:00"));
  recordEvent(db, "wake", DAY, { trigger: "wake_word" }, istWallToMs(DAY, "06:30"));
  const t = todayData(db, "2026-11-09");
  assert.deepEqual(t.training.session, { title: "Chest / Triceps", exercises: [{ name: "Flat Dumbbell Bench Press", sets: 3 }] });
  assert.equal(todayData(db, DAY).sleep?.hours, 7.5);
});

test("week: seven days, what was trained, targets, coverage and the next split", () => {
  const w = weekData(world(), DAY);
  assert.deepEqual([w.from, w.to, w.days.length], ["2026-11-09", "2026-11-15", 7]);
  const mon = w.days[0];
  const tue = w.days[1];
  assert.deepEqual([mon.date, mon.trained, mon.protein], ["2026-11-09", ["lift"], 100]);
  assert.deepEqual([tue.trained, tue.protein, tue.plan.done], [["run"], 26, 2]);
  assert.deepEqual([w.fitness.runs, w.fitness.crossfit], [{ count: 1, km: 5 }, 0]);
  assert.deepEqual(w.coverage.map((c) => [c.group, c.days_since]), [
    ["chest", 2], ["triceps", null], ["back", null], ["biceps", null], ["shoulders", null], ["legs", null],
  ].map(([g, d]) => [g, d]).filter(Boolean) as [string, number | null][], "chest trained Monday, two days before Wednesday");
  assert.ok(w.next_split && w.next_split !== "Chest / Triceps", "chest was just trained");
  assert.deepEqual([w.protein.days_logged, w.protein.days_in_band, w.protein.avg], [2, 1, 63]);
});

test("the views expose only the fields they declare", () => {
  const db = world();
  const keys = (o: object) => Object.keys(o).sort();
  const t = todayData(db, DAY);
  assert.deepEqual(keys(t), ["attention", "date", "label", "locked", "plan", "progress", "protein", "reminders", "sleep", "summary", "training", "when"]);
  assert.deepEqual(keys(t.plan[0]), ["lane", "optional", "status", "title"]);
  assert.deepEqual(keys(t.reminders.upcoming[0]), ["at", "id", "text"]);
  assert.deepEqual(keys(t.reminders.tasks[0]), ["days_overdue", "due", "id", "overdue", "text"]);
  const w = weekData(db, DAY);
  assert.deepEqual(keys(w), ["coverage", "days", "fitness", "from", "next_split", "protein", "to", "today"]);
  assert.deepEqual(keys(w.days[0]), ["date", "label", "lanes", "plan", "protein", "trained", "when"]);
  const text = JSON.stringify([t, w]);
  for (const secret of ["payload_json", "message_id", "raw_content", "parsed_json", "\"ts\""]) assert.ok(!text.includes(secret), secret);
});

test("an empty database is a valid, empty dashboard", () => {
  const db = migratedDb();
  const t = todayData(db, DAY);
  assert.deepEqual([t.plan, t.training.session, t.training.activities, t.reminders.tasks, t.protein.total], [[], null, [], [], 0]);
  const w = weekData(db, DAY);
  assert.equal(w.days.every((d) => d.trained.length === 0 && d.protein === null), true);
  assert.equal(w.next_split, null);
  assert.deepEqual([w.protein.avg, w.protein.days_logged], [null, 0]);
});

// ------------------------------------------------------------------ v2: attention, tidy tasks, progress, week states

test("today: only today has an attention list, built from overdue tasks, open plan items, protein and the lift floor", () => {
  const db = world();
  db.run("INSERT INTO target (lane, metric, period, floor, goal, active) VALUES ('fitness', 'lift_sessions', 'week', 2, 3, 1)");
  const t = todayData(db, DAY, DAY);
  assert.equal(t.when, "today");
  const kinds = t.attention.map((a) => a.kind);
  assert.deepEqual(kinds, ["task", "plan", "protein", "lifts"].filter((k) => kinds.includes(k as never)));
  assert.ok(t.attention.some((a) => a.kind === "task" && /buy cement: 2 days overdue/.test(a.text)), "the task and its age");
  assert.ok(t.attention.some((a) => a.kind === "protein" && a.text === "Protein 26 of 90 g so far"));
  assert.ok(t.attention.some((a) => a.kind === "lifts" && a.text === "Lifts this week: 1 of at least 2"));

  assert.deepEqual(todayData(db, "2026-11-09", DAY).attention, [], "a past day has none");
  assert.deepEqual(todayData(db, "2026-11-12", DAY).attention, [], "nor a future one");
  assert.deepEqual([todayData(db, "2026-11-09", DAY).when, todayData(db, "2026-11-12", DAY).when], ["past", "future"]);
});

test("today: dictated task text is shortened and its age is a number, not a guess", () => {
  const db = migratedDb();
  insertReminder(db, { text: "buy switches three switches and uh two kg of black cement and a sponge and some more things from the hardware shop near home", dueDate: "2026-11-03" }, NOW);
  const task = todayData(db, "2026-11-21", "2026-11-21").reminders.tasks[0];
  assert.ok(task.text.length <= 90 && task.text.endsWith("…"));
  assert.deepEqual([task.overdue, task.days_overdue], [true, 18]);
  assert.equal(todayData(db, "2026-11-03", "2026-11-21").reminders.tasks[0].days_overdue, 0);
});

test("today: study tracks with done/total and the next unit, and what is being read", () => {
  const db = migratedDb();
  loadStudySeed(db, { tracks: [{ id: "t", title: "Interview prep", lane: "study", lists: [{ id: "dsa", title: "DSA", units: [
    { ordinal: 1, title: "Two Sum" }, { ordinal: 2, title: "Valid Anagram" }, { ordinal: 3, title: "Group Anagrams" },
  ] }] }] }, now);
  db.run("UPDATE pointer SET ordinal = 3 WHERE list_id = 'dsa'");
  db.run("INSERT INTO reading_item (title, author, kind, source, state, started_at) VALUES ('A Splendid Exchange', 'William Bernstein', 'book', 'user', 'sampling', '2026-11-21T05:00:00Z')");
  const p = todayData(db, DAY, DAY).progress;
  assert.deepEqual(p.study.map((s) => [s.track, s.list, s.done, s.total, s.next]), [["Interview prep", "DSA", 2, 3, "Group Anagrams"]]);
  assert.deepEqual(p.reading.map((r) => [r.title, r.author, r.state]), [["A Splendid Exchange", "William Bernstein", "sampling"]]);
});

test("week: days know whether they are past, today or future, and break the plan down by lane", () => {
  const w = weekData(world(), DAY, "2026-11-11");
  assert.deepEqual(w.days.map((d) => d.when), ["past", "past", "today", "future", "future", "future", "future"]);
  const tue = w.days[1];
  assert.deepEqual(tue.lanes.map((l) => [l.lane, l.done, l.total]).sort(), [["fitness", 1, 2], ["study", 1, 1]].sort());
});
