// Clearing test data without touching the schema, the seeded plan content, or the day-loop job schedules.
//
// Scopes are explicit and composable so nothing real is deleted by accident:
//
//   logs       interaction_logs, chat_log, processed_update
//   workouts   workout sessions, exercises, sets, runs and CrossFit, protein numbers and entries, and the v1 workout_logs
//              (the exercise catalog is kept)
//   reminders  reminders                            (+ the matching delayed alarms: see agent.resetData)
//   reading    reading_queue                        (v1 table)
//   snooze     the pause (config 'mute', and the v1 bot_state snooze keys)
//   plan       revision, event, inbox, plan_item, day_plan, override, note, feedback
//   pointers   every pointer back to unit 1         (units themselves are kept)
//   shelf      reading_item states back to seeded (queued/backlog); hand-added books removed;
//              jots and reading progress cleared
//
// NOT touched by any scope: tables/migrations, track/unit_list/unit content, config (except 'mute'), lane, target,
// pattern, rotation, other bot_state keys.

import type { Db } from "./db/db.ts";

export const RESET_SCOPES = ["logs", "workouts", "reminders", "reading", "snooze", "plan", "pointers", "shelf"] as const;
export type ResetScope = (typeof RESET_SCOPES)[number];

export class ResetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResetError";
  }
}

/** Child tables first so foreign keys never block a delete. */
const TABLES: Record<Exclude<ResetScope, "snooze" | "pointers" | "shelf">, string[]> = {
  logs: ["interaction_logs", "chat_log", "processed_update"],
  workouts: ["session_set", "session_exercise", "workout_session", "metric_log", "protein_entry", "activity_log", "workout_logs"],
  reminders: ["reminders"],
  reading: ["reading_queue"],
  plan: ["revision", "event", "inbox", "plan_item", "day_plan", "override", "note", "feedback"],
};

/** Anything the user changed: moved out of its seeded state, or added by hand (no seed_key). */
const SHELF_DIRTY = "seed_key IS NULL OR state <> CASE source WHEN 'queue' THEN 'queued' ELSE 'backlog' END";

const SNOOZE_WHERE ="key IN ('snooze_until', 'snooze_reason')";

export function parseScopes(input: string | string[]): ResetScope[] {
  const raw = (Array.isArray(input) ? input : input.split(",")).map((s) => s.trim()).filter(Boolean);
  if (raw.length === 0) throw new ResetError(`scope is required: ${RESET_SCOPES.join(", ")} or all`);
  const out = new Set<ResetScope>();
  for (const s of raw) {
    if (s === "all") RESET_SCOPES.forEach((x) => out.add(x));
    else if ((RESET_SCOPES as readonly string[]).includes(s)) out.add(s as ResetScope);
    else throw new ResetError(`unknown scope "${s}" (valid: ${RESET_SCOPES.join(", ")}, all)`);
  }
  return RESET_SCOPES.filter((s) => out.has(s)); // stable order
}

function countRows(db: Db, scope: ResetScope): number {
  const c = (sql: string) => db.all<{ c: number }>(sql)[0].c;
  if (scope === "snooze") return c(`SELECT COUNT(*) AS c FROM bot_state WHERE ${SNOOZE_WHERE}`) + c("SELECT COUNT(*) AS c FROM config WHERE key = 'mute'");
  if (scope === "pointers") return c("SELECT COUNT(*) AS c FROM pointer WHERE ordinal <> 1");
  if (scope === "shelf") return c(`SELECT COUNT(*) AS c FROM reading_item WHERE ${SHELF_DIRTY} OR progress IS NOT NULL`) + c("SELECT COUNT(*) AS c FROM jot");
  return TABLES[scope].reduce((n, t) => n + c(`SELECT COUNT(*) AS c FROM ${t}`), 0);
}

/**
 * Returns rows affected per scope. dryRun counts without deleting. For `pointers` the count is
 * the number of pointers that are not already at unit 1.
 */
export function resetData(db: Db, scopes: ResetScope[], dryRun: boolean): Record<string, number> {
  const result: Record<string, number> = {};
  const apply = () => {
    for (const scope of scopes) {
      result[scope] = countRows(db, scope);
      if (dryRun) continue;
      if (scope === "snooze") {
        db.run(`DELETE FROM bot_state WHERE ${SNOOZE_WHERE}`); // v1 keys
        db.run("DELETE FROM config WHERE key = 'mute'");
      }
      else if (scope === "pointers") db.run("UPDATE pointer SET ordinal = 1 WHERE ordinal <> 1");
      else if (scope === "shelf") {
        db.run("DELETE FROM jot");
        db.run("UPDATE reading_item SET progress = NULL WHERE progress IS NOT NULL");
        db.run("DELETE FROM reading_item WHERE seed_key IS NULL");
        db.run(
          `UPDATE reading_item SET state = CASE source WHEN 'queue' THEN 'queued' ELSE 'backlog' END,
                  started_at = NULL, ended_at = NULL, drop_reason = NULL WHERE ${SHELF_DIRTY}`,
        );
      }
      else for (const t of TABLES[scope]) db.run(`DELETE FROM ${t}`);
    }
  };
  if (dryRun) apply();
  else db.transaction(apply);
  return result;
}
