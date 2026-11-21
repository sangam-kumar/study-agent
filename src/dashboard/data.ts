// What the dashboard shows. Two read-only views with explicit fields: nothing is passed through from a table,
// so a column added later never reaches the page by accident. Built from the same functions the chat commands use.

import type { Db } from "../db/db.ts";
import { loadDayRow, loadItems, sleepNights } from "../day.ts";
import {
  daysSinceTrained, loadSession, proteinBand, proteinEntries, proteinFor, suggestSplit, weekFitness,
} from "../fitness.ts";
import { addDays, dateLabel, weekStart } from "../time.ts";

const GROUPS = ["chest", "triceps", "back", "biceps", "shoulders", "legs"] as const;

export interface TodayData {
  date: string;
  label: string;
  locked: boolean;
  plan: { title: string; lane: string; status: string; optional: boolean }[];
  protein: { total: number; floor: number; ceiling: number; entries: { label: string; grams: number }[] };
  training: {
    session: { title: string; exercises: { name: string; sets: number }[] } | null;
    activities: { kind: string; distance_km: number | null; duration_min: number | null }[];
  };
  reminders: { upcoming: { id: number; text: string; at: string }[]; tasks: { id: number; text: string; due: string; overdue: boolean }[] };
  sleep: { hours: number } | null;
}

export function todayData(db: Db, date: string): TodayData {
  const band = proteinBand(db);
  const sess = loadSession(db, date);
  const slept = sleepNights(db, date, date)[0];
  return {
    date,
    label: dateLabel(date),
    locked: loadDayRow(db, date)?.status === "locked",
    plan: loadItems(db, date).map((i) => ({ title: i.title, lane: i.lane, status: i.status, optional: !!i.optional })),
    protein: {
      total: Math.round(proteinFor(db, date) ?? 0),
      ...band,
      entries: proteinEntries(db, date).map((e) => ({ label: e.label, grams: Math.round(e.grams) })),
    },
    training: {
      session: sess ? { title: sess.title ?? "Workout", exercises: sess.exercises.map((e) => ({ name: e.name, sets: e.sets.length })) } : null,
      activities: db.all<{ kind: string; distance_km: number | null; duration_min: number | null }>(
        "SELECT kind, distance_km, duration_min FROM activity_log WHERE date = ? ORDER BY id", date,
      ).map((a) => ({ kind: a.kind, distance_km: a.distance_km, duration_min: a.duration_min })),
    },
    reminders: {
      upcoming: db.all<{ id: number; text: string; trigger_at: number }>(
        "SELECT id, COALESCE(text, json_extract(payload_json, '$.text')) AS text, trigger_at FROM reminders WHERE status = 'pending' AND due_date IS NULL ORDER BY trigger_at LIMIT 10",
      ).map((r) => ({ id: r.id, text: r.text, at: new Date(r.trigger_at).toISOString() })),
      tasks: db.all<{ id: number; text: string; due_date: string }>(
        "SELECT id, COALESCE(text, json_extract(payload_json, '$.text')) AS text, due_date FROM reminders WHERE status = 'pending' AND due_date IS NOT NULL ORDER BY due_date LIMIT 10",
      ).map((t) => ({ id: t.id, text: t.text, due: t.due_date, overdue: t.due_date < date })),
    },
    sleep: slept ? { hours: Math.round(slept.hours * 10) / 10 } : null,
  };
}

export interface WeekData {
  /** The date asked for (highlighted in the week). */
  today: string;
  from: string;
  to: string;
  days: { date: string; label: string; plan: { done: number; total: number }; protein: number | null; trained: string[] }[];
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

export function weekData(db: Db, date: string): WeekData {
  const from = weekStart(date);
  const to = addDays(from, 6);
  const band = proteinBand(db);
  const w = weekFitness(db, to);
  const lift = w.target("lift_sessions");
  const mob = w.target("mobility_sessions");

  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => {
    const items = loadItems(db, d);
    const trained: string[] = [];
    const sess = loadSession(db, d);
    if (sess) trained.push(sess.kind);
    for (const a of db.all<{ kind: string }>("SELECT DISTINCT kind FROM activity_log WHERE date = ?", d)) trained.push(a.kind);
    const p = proteinFor(db, d);
    return {
      date: d, label: dateLabel(d),
      plan: { done: items.filter((i) => i.status === "done").length, total: items.length },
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
