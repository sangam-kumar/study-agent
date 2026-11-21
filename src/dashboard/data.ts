// What the dashboard shows. Two read-only views with explicit fields: nothing is passed through from a table,
// so a column added later never reaches the page by accident. Built from the same functions the chat commands use.

import type { Db } from "../db/db.ts";
import { loadDayRow, loadItems, sleepNights } from "../day.ts";
import {
  daysSinceTrained, loadSession, proteinBand, proteinEntries, proteinFor, suggestSplit, weekFitness,
} from "../fitness.ts";
import { currentReading } from "../reading.ts";
import { queryPlan } from "../seed.ts";
import { addDays, dateLabel, dayNumber, weekStart } from "../time.ts";

const GROUPS = ["chest", "triceps", "back", "biceps", "shoulders", "legs"] as const;
const LANES = ["fitness", "study", "reading", "personal"] as const;

/** Long dictated text is shortened for display; the full text stays in the bot. */
const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

export interface Attention {
  kind: "task" | "protein" | "plan" | "lifts";
  text: string;
}

export interface TodayData {
  date: string;
  label: string;
  /** "today", "past" or "future", relative to the real today. */
  when: "today" | "past" | "future";
  locked: boolean;
  summary: {
    plan: { done: number; total: number };
    protein: { total: number; floor: number };
    trained: string[];
  };
  /** Things that want a decision or an action. Only built for today. */
  attention: Attention[];
  plan: { title: string; lane: string; status: string; optional: boolean }[];
  protein: { total: number; floor: number; ceiling: number; entries: { label: string; grams: number }[] };
  training: {
    session: { title: string; exercises: { name: string; sets: number }[] } | null;
    activities: { kind: string; distance_km: number | null; duration_min: number | null }[];
  };
  reminders: {
    upcoming: { id: number; text: string; at: string }[];
    tasks: { id: number; text: string; due: string; overdue: boolean; days_overdue: number }[];
  };
  progress: {
    study: { track: string; list: string; done: number; total: number; next: string | null; finished: boolean }[];
    reading: { title: string; author: string | null; state: string }[];
  };
  sleep: { hours: number } | null;
}

export function todayData(db: Db, date: string, realToday: string = date): TodayData {
  const band = proteinBand(db);
  const sess = loadSession(db, date);
  const slept = sleepNights(db, date, date)[0];
  const items = loadItems(db, date);
  const activities = db.all<{ kind: string; distance_km: number | null; duration_min: number | null }>(
    "SELECT kind, distance_km, duration_min FROM activity_log WHERE date = ? ORDER BY id", date,
  ).map((a) => ({ kind: a.kind, distance_km: a.distance_km, duration_min: a.duration_min }));
  const total = Math.round(proteinFor(db, date) ?? 0);
  const when = date === realToday ? "today" : date < realToday ? "past" : "future";

  const tasks = db.all<{ id: number; text: string; due_date: string }>(
    "SELECT id, COALESCE(text, json_extract(payload_json, '$.text')) AS text, due_date FROM reminders WHERE status = 'pending' AND due_date IS NOT NULL ORDER BY due_date LIMIT 10",
  ).map((t) => ({
    id: t.id, text: clip(t.text, 90), due: t.due_date,
    overdue: t.due_date < date, days_overdue: Math.max(0, dayNumber(date) - dayNumber(t.due_date)),
  }));

  const attention: Attention[] = [];
  if (when === "today") {
    for (const t of tasks.filter((x) => x.overdue)) {
      attention.push({ kind: "task", text: `${t.text}: ${t.days_overdue} day${t.days_overdue === 1 ? "" : "s"} overdue` });
    }
    const open = items.filter((i) => i.status === "planned" && !i.optional);
    if (open.length > 0) attention.push({ kind: "plan", text: `${open.length} thing${open.length === 1 ? "" : "s"} left on today's plan: ${open.map((i) => clip(i.title, 40)).join("; ")}` });
    if (total < band.floor) attention.push({ kind: "protein", text: `Protein ${total} of ${band.floor} g so far` });
    const w = weekFitness(db, date);
    const lift = w.target("lift_sessions");
    if (lift.floor && w.lifts < lift.floor) attention.push({ kind: "lifts", text: `Lifts this week: ${w.lifts} of at least ${lift.floor}` });
  }

  const reading = currentReading(db);
  return {
    date,
    label: dateLabel(date),
    when,
    locked: loadDayRow(db, date)?.status === "locked",
    summary: {
      plan: { done: items.filter((i) => i.status === "done").length, total: items.length },
      protein: { total, floor: band.floor },
      trained: [...(sess ? [sess.kind] : []), ...activities.map((a) => a.kind)],
    },
    attention,
    plan: items.map((i) => ({ title: i.title, lane: i.lane, status: i.status, optional: !!i.optional })),
    protein: { total, ...band, entries: proteinEntries(db, date).map((e) => ({ label: e.label, grams: Math.round(e.grams) })) },
    training: {
      session: sess ? { title: sess.title ?? "Workout", exercises: sess.exercises.map((e) => ({ name: e.name, sets: e.sets.length })) } : null,
      activities,
    },
    reminders: {
      upcoming: db.all<{ id: number; text: string; trigger_at: number }>(
        "SELECT id, COALESCE(text, json_extract(payload_json, '$.text')) AS text, trigger_at FROM reminders WHERE status = 'pending' AND due_date IS NULL ORDER BY trigger_at LIMIT 10",
      ).map((r) => ({ id: r.id, text: clip(r.text, 90), at: new Date(r.trigger_at).toISOString() })),
      tasks,
    },
    progress: {
      study: queryPlan(db).map((p) => ({
        track: p.trackTitle, list: p.listTitle, done: Math.max(0, Math.min(p.ordinal - 1, p.total)), total: p.total,
        next: p.next ? clip(p.next.title, 60) : null, finished: p.finished,
      })),
      reading: reading.map((r) => ({ title: clip(r.title, 70), author: r.author, state: r.state })),
    },
    sleep: slept ? { hours: Math.round(slept.hours * 10) / 10 } : null,
  };
}

export interface WeekDay {
  date: string;
  label: string;
  /** Past days can have missed things; future days are only planned. */
  when: "past" | "today" | "future";
  plan: { done: number; total: number };
  lanes: { lane: string; done: number; total: number }[];
  protein: number | null;
  trained: string[];
}

export interface WeekData {
  /** The date asked for (highlighted in the week). */
  today: string;
  from: string;
  to: string;
  days: WeekDay[];
  fitness: {
    lifts: { done: number; floor: number | null; goal: number | null };
    mobility: { done: number; floor: number | null; goal: number | null };
    runs: { count: number; km: number };
    crossfit: number;
  };
  coverage: { group: string; days_since: number | null }[];
  next_split: string | null;
  protein: { avg: number | null; days_logged: number; days_in_band: number; floor: number; ceiling: number };
}

export function weekData(db: Db, date: string, realToday: string = date): WeekData {
  const from = weekStart(date);
  const to = addDays(from, 6);
  const band = proteinBand(db);
  const w = weekFitness(db, to);
  const lift = w.target("lift_sessions");
  const mob = w.target("mobility_sessions");

  const days: WeekDay[] = Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => {
    const items = loadItems(db, d);
    const trained: string[] = [];
    const sess = loadSession(db, d);
    if (sess) trained.push(sess.kind);
    for (const a of db.all<{ kind: string }>("SELECT DISTINCT kind FROM activity_log WHERE date = ?", d)) trained.push(a.kind);
    const p = proteinFor(db, d);
    return {
      date: d, label: dateLabel(d),
      when: d === realToday ? "today" : d < realToday ? "past" : "future",
      plan: { done: items.filter((i) => i.status === "done").length, total: items.length },
      lanes: LANES.map((lane) => {
        const l = items.filter((i) => i.lane === lane);
        return { lane, done: l.filter((i) => i.status === "done").length, total: l.length };
      }).filter((l) => l.total > 0),
      protein: p === null ? null : Math.round(p),
      trained,
    };
  });

  const logged = days.filter((d) => d.protein !== null);
  const since = daysSinceTrained(db, addDays(date, 1));
  return {
    today: date, from, to, days,
    fitness: {
      lifts: { done: w.lifts, floor: lift.floor, goal: lift.goal },
      mobility: { done: w.mobility, floor: mob.floor, goal: mob.goal },
      runs: { count: w.runs, km: Math.round(w.runKm * 10) / 10 },
      crossfit: w.crossfit,
    },
    coverage: GROUPS.map((g) => ({ group: g, days_since: since[g] ?? null })),
    next_split: suggestSplit(db, addDays(date, 1))?.label ?? null,
    protein: {
      avg: logged.length ? Math.round(logged.reduce((a, d) => a + (d.protein ?? 0), 0) / logged.length) : null,
      days_logged: logged.length,
      days_in_band: logged.filter((d) => (d.protein ?? 0) >= band.floor && (d.protein ?? 0) <= band.ceiling).length,
      ...band,
    },
  };
}
