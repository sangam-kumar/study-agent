import { test } from "node:test";
import assert from "node:assert/strict";
import { findDuplicate, getReminder, insertReminder, morningTaskLine, reviewOverdue, sameThing } from "../src/reminders.ts";
import { istWallToMs } from "../src/time.ts";
import { migratedDb } from "./helpers.ts";

const at = (d: string) => istWallToMs(d, "09:00");

test("sameThing: the same words, loosely; different things sharing a word are not the same", () => {
  assert.ok(sameThing("Call the bank about the card", "call bank about card"));
  assert.ok(sameThing("submit the Amazon application", "Submit Amazon application please"));
  assert.ok(!sameThing("buy switches", "buy cement"));
  assert.ok(!sameThing("call mom", "call the bank"));
  assert.ok(sameThing("pay rent", "Pay rent!"), "identical after cleaning counts even when short");
  assert.ok(!sameThing("pay rent", "pay electricity bill rent"));
});

test("findDuplicate: near-identical wording on the same day is caught; another day is not", () => {
  const db = migratedDb();
  const NOW = at("2026-11-09");
  insertReminder(db, { text: "Submit the Amazon application", dueDate: "2026-11-13" }, NOW);
  assert.ok(findDuplicate(db, "submit amazon application please", { dueDate: "2026-11-13" }));
  assert.equal(findDuplicate(db, "submit amazon application please", { dueDate: "2026-11-14" }), null);
  assert.equal(findDuplicate(db, "buy switches", { dueDate: "2026-11-13" }), null);
});

function overdueTask(due = "2026-11-10") {
  const db = migratedDb();
  const id = insertReminder(db, { text: "buy cement", dueDate: due }, at("2026-11-09"));
  return { db, id };
}

test("overdue: shown on mornings 1 and 2, asked on 3, closed on 4, never deleted", () => {
  const { db, id } = overdueTask("2026-11-10");
  const status = () => getReminder(db, id)!.status;

  assert.match(morningTaskLine(db, "2026-11-10"), /buy cement <i>\(today\)<\/i>/, "due today is not overdue");

  reviewOverdue(db, "2026-11-11");
  assert.match(morningTaskLine(db, "2026-11-11"), /📌 buy cement <i>\(overdue\)<\/i>/);
  reviewOverdue(db, "2026-11-12");
  assert.match(morningTaskLine(db, "2026-11-12"), /📌 buy cement <i>\(overdue\)<\/i>/);

  reviewOverdue(db, "2026-11-13");
  const ask = morningTaskLine(db, "2026-11-13");
  assert.match(ask, /🤔 Still needed\? <b>buy cement<\/b>/);
  assert.match(ask, new RegExp(`/done ${id}.*?/cancel ${id}`));
  assert.doesNotMatch(ask, /📌/, "no longer listed as an ordinary overdue task");
  assert.equal(status(), "pending");

  assert.deepEqual(reviewOverdue(db, "2026-11-14").map((r) => r.text), ["buy cement"]);
  assert.equal(status(), "cancelled");
  assert.match(morningTaskLine(db, "2026-11-14"), /🧹 Closed, overdue for too long: buy cement/);
  assert.equal(morningTaskLine(db, "2026-11-15"), "", "and it is gone the day after");
  assert.equal(db.all("SELECT 1 FROM reminders WHERE id = ?", id).length, 1, "the row is kept");
});

test("rendering the morning twice, or reviewing twice, counts one morning once", () => {
  const { db, id } = overdueTask("2026-11-10");
  for (let i = 0; i < 5; i++) reviewOverdue(db, "2026-11-11");
  assert.equal(db.all<{ nags: number }>("SELECT nags FROM reminders WHERE id = ?", id)[0].nags, 1);
  for (let i = 0; i < 3; i++) morningTaskLine(db, "2026-11-11");
  assert.equal(db.all<{ nags: number }>("SELECT nags FROM reminders WHERE id = ?", id)[0].nags, 1, "rendering does not count");
});

test("a task done before it runs out is simply done; one due in the future is untouched", () => {
  const { db, id } = overdueTask("2026-11-10");
  const later = insertReminder(db, { text: "renew passport", dueDate: "2026-12-01" }, at("2026-11-09"));
  reviewOverdue(db, "2026-11-11");
  db.run("UPDATE reminders SET status = 'done' WHERE id = ?", id);
  assert.deepEqual(reviewOverdue(db, "2026-11-14"), []);
  assert.equal(getReminder(db, later)!.status, "pending");
  assert.equal(db.all<{ nags: number }>("SELECT nags FROM reminders WHERE id = ?", later)[0].nags, 0);
});

// ------------------------------------------------------------------ the morning tip (19.3)

import { applyOp } from "../src/ops.ts";
import { morningTip, renderMorning } from "../src/day.ts";

const now = () => new Date("2026-11-10T01:00:00Z");
const add = (db: ReturnType<typeof migratedDb>, lane: "fitness" | "study" | "reading" | "personal", title: string) =>
  applyOp(db, { type: "add_item", date: "2026-11-10", lane, title }, { now });

test("the tip only suggests what is on today's plan", () => {
  const db = migratedDb();
  assert.match(morningTip(db, "2026-11-10"), /^Nothing planned today\. Say "add call mom"/);

  add(db, "study", "DSA: Two Sum");
  add(db, "reading", "Read: DDIA ch3");
  const tip = morningTip(db, "2026-11-10");
  assert.match(tip, /"done with DSA", "skip reading", "feeling low"/);
  assert.doesNotMatch(tip, /gym/i, "no gym planned, no gym tip");

  add(db, "fitness", "Gym: Chest / Triceps");
  assert.match(morningTip(db, "2026-11-10"), /"done with gym", "skip DSA"/);
});

test("a mobility or run day names that, and a finished day says so", () => {
  const db = migratedDb();
  add(db, "fitness", "Mobility (lower)");
  assert.match(morningTip(db, "2026-11-10"), /"done with mobility"/);
  for (const row of db.all<{ id: number }>("SELECT id FROM plan_item")) applyOp(db, { type: "set_item_status", item_id: row.id, status: "done" }, { now });
  assert.match(morningTip(db, "2026-11-10"), /^Everything on today's plan is done or skipped\./);
});

test("the morning message carries the tip", () => {
  const db = migratedDb();
  add(db, "study", "DSA: Two Sum");
  assert.match(renderMorning(db, "2026-11-10"), /<i>Tell me as you go: "done with DSA", "feeling low"\. \/plan to see this again\.<\/i>/);
});
