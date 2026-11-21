// Questions about your own data, answered by code. The model only says what is being asked (topic, scope, date);
// every answer comes from the same renderers the slash commands use, so a question and its command never disagree.

import type { Db } from "./db/db.ts";
import { loadItems, renderPlan, renderSleep } from "./day.ts";
import { loadSession, proteinBand, proteinFor, renderGymWeek, renderProteinDay, renderSession } from "./fitness.ts";
import { renderReminderList } from "./reminders.ts";
import { addDays, dateLabel } from "./time.ts";
import { renderWeekly } from "./weekly.ts";

export const QUESTION_TOPICS = ["status", "plan", "gym", "protein", "sleep", "reminders", "week"] as const;
export type QuestionTopic = (typeof QUESTION_TOPICS)[number];

const DONE = new Set(["done"]);

/** One compact picture of a day: plan, session, protein, open reminders. */
export function statusSummary(db: Db, date: string, nowMs: number): string {
  const items = loadItems(db, date);
  const done = items.filter((i) => DONE.has(i.status)).length;
  const open = items.filter((i) => i.status === "planned");
  const sess = loadSession(db, date);
  const acts = db.all<{ kind: string; distance_km: number | null; duration_min: number | null }>(
    "SELECT kind, distance_km, duration_min FROM activity_log WHERE date = ? ORDER BY id", date,
  );
  const { floor, ceiling } = proteinBand(db);
  const protein = Math.round(proteinFor(db, date) ?? 0);
  const reminders = db.all<{ c: number }>("SELECT COUNT(*) AS c FROM reminders WHERE status IN ('pending','dispatched')")[0].c;

  const lines = [`📋 <b>${dateLabel(date)}</b>`];
  lines.push(items.length === 0 ? "Plan: nothing planned." : `Plan: ${done}/${items.length} done${open.length ? `; open: ${open.map((i) => i.title).join(", ")}` : ""}`);
  const training = [
    ...(sess ? [`${sess.title ?? "Workout"} (${sess.exercises.length} exercise${sess.exercises.length === 1 ? "" : "s"})`] : []),
    ...acts.map((a) => (a.kind === "run" ? "run" : "CrossFit") + (a.distance_km ? ` ${a.distance_km} km` : "") + (a.duration_min ? ` ${Math.round(a.duration_min)} min` : "")),
  ];
  lines.push(training.length ? `Training: ${training.join(" + ")}` : "Training: nothing logged yet.");
  lines.push(`🥩 Protein ${protein} g (aim ${floor}–${ceiling})`);
  lines.push(`⏰ ${reminders} open reminder${reminders === 1 ? "" : "s"}${reminders ? " (/reminders)" : ""}`);
  return lines.join("\n");
}

/** The reply to a question. Never changes anything. */
export function answerQuestion(db: Db, topic: QuestionTopic, scope: "day" | "week", date: string, nowMs: number): string {
  switch (topic) {
    case "plan":
      return renderPlan(db, date);
    case "gym":
      return scope === "week" ? renderGymWeek(db, date) : renderSession(db, date);
    case "protein":
      return renderProteinDay(db, date);
    case "sleep":
      return renderSleep(db, date);
    case "reminders":
      return renderReminderList(db, nowMs);
    case "week":
      return renderWeekly(db, addDays(date, 6 - weekdayOf(date)));
    case "status":
      return statusSummary(db, date, nowMs);
  }
}

const weekdayOf = (date: string): number => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
