# Phase 19: Questions from data, reminder hygiene, contextual tips — Implementation Guide

> **Goal:** asking about your own state ("what's my status", "today's workout log", "how's my protein", "sleep log") returns the real data instead of a placeholder; reminders you stopped caring about stop nagging; the morning tip only suggests things that are actually in today's plan.
>
> **Source:** `docs/backlog.md` — **Q1, Q2, Q3, Q4**, design **N4, N6**.
>
> **Principle:** the model only decides *what is being asked*; the answer is built by code from the same renderers the slash commands use, so a spoken question and a command can never disagree. No question is answered from the model's imagination.

## 1. What goes wrong today

| You did | What happened | Cause |
|---|---|---|
| Asked "today's status" or "what's the workout log for today" | A placeholder chat reply ("Here is your status for today.") | Questions fall into `chat`, whose card forbids claiming facts, so there was nothing to say |
| Asked "sleep log" | "No nights recorded yet" although "good night" had been said | `sleepNights` needs a wake word *and* a bedtime; with only bedtimes the answer says nothing useful |
| Had two overdue date-only tasks | Both listed every morning indefinitely | Tasks stay `pending` until done or cancelled |
| Got the morning tip | Always "done with gym…" even with no gym planned | The footer is fixed text |

## 2. Questions (Q1, N6, Q2)

New model intent **`question`**: a read-only question about your own data. Fields: `topic` and `scope`.

| topic | Answered with (same code as the command) |
|---|---|
| `plan` | `renderPlan(date)` (`/plan`) |
| `gym` | the day's session (`renderSession`), or this week (`renderGymWeek`) when the scope is week; "nothing logged yet" says so |
| `protein` | the day's entries against the 90–120 g band (the `/protein` view) |
| `sleep` | the last 7 nights; Q2 below |
| `reminders` | `renderReminderList` (`/reminders`) |
| `week` | `renderWeekly` (`/week`) |
| `status` | one compact summary: today's plan items done/total, today's session line, protein vs band, open reminders count |

* `date` defaults to today; "yesterday" is a date the model gives from the calendar.
* A question never changes anything and is never saved to the inbox.
* The classify card separates `question` from `chat` (small talk) and from the change intents (a question has no verb that changes something).

### Sleep (Q2)

* With at least one wake+bed pair: the last 7 nights with hours, as today.
* With bedtimes but no wake words: list the recent bedtimes and say what is missing — "bedtimes noted Mon 22:40, Tue 23:10; say **up** when you wake and I can work out the hours."
* With nothing: how to log one (unchanged). Bedtimes are recorded by the `status` intent, so this works from Phase 16b onward; earlier days may genuinely be empty.

## 3. Reminder hygiene (Q3)

* New columns on `reminders`: `nags` (how many mornings an overdue task has been shown) and `nag_date` (so one morning counts once, however many times it is rendered).
* **Mornings 1 and 2** an overdue date-only task shows as today: `(overdue)`.
* **Morning 3** it is shown once with a question: *"still needed? `/done 7` or `/cancel 7`; I'll close it tomorrow if I hear nothing."*
* **Morning 4** it is closed automatically (`status = cancelled`, an event is recorded) and the morning message says what was closed. Nothing is deleted; `/reminders` history and the `reminders` view keep it.
* **Near-duplicates:** creating a reminder or task whose words are nearly the same as one already open (word overlap ≥ 75%, ignoring filler) does not add a second one; the reply names the existing one with its id and date. Different things that merely share a word ("buy switches" / "buy cement") are not duplicates; hygiene above handles their nagging.
* A task done late, or with a new due date, resets nothing it should not: `nags` only counts overdue mornings.

## 4. Contextual tip (Q4)

The morning footer is built from today's plan: up to two examples from the **open** items (fitness → "done with gym", study → "done with DSA", reading → "done with reading"), then "feeling low". With nothing planned: *Nothing planned. Say "add call mom" to add something.* `/plan` is always mentioned.

## 5. N4 and N7 (no new code)

* **N4 (act, show, undo; ask only when destructive):** already the behaviour since Phases 16–16b: changes reply with what changed and `/undo`; answers that mutate need confidence ≥ 0.8; destructive changes (nothing in the model path deletes data) stay behind commands.
* **N7 (eval set from real messages):** `npm run live-check` is that set; every phrase that failed in real use is added there with the fix.

## 6. Sub-steps

Each ends with typecheck, test typecheck and tests green, and its own commit.

- [x] **19.1 Questions.** `question` intent, `answerQuestion`, shared renderers (`/protein`, `/sleep` reuse them), sleep with partial data (Q1, N6, Q2); tests and live-check.
- [x] **19.2 Reminder hygiene.** Migration 12 (`nags`, `nag_date`), morning bump / ask / auto-close, near-duplicate guard (Q3); tests.
- [x] **19.3 Contextual tip (Q4).** Footer from today's open items; tests.
- [x] **19.4 Docs.** `/help`, this doc, plan, backlog (Q1–Q4, N4, N6).

## 7. Validation

```
npm run typecheck && npm run typecheck:tests && npm test
npm run live-check -- --only question
```

After deploy: "what's my status", "what's today's workout log", "how's my protein", "sleep log", "what reminders do I have" return real data and change nothing; an overdue task shows on mornings 1–2, asks on 3, is closed on 4; a day with no gym planned has a morning tip without "gym".

## 8. Where the build differs

* **An exact-duplicate guard already existed** (`findDuplicate`, same text and same time or day). It now uses `sameThing`: identical after cleaning, or at least 75% word overlap with three or more words. The rest of the rule (same day for tasks, same minute for reminders) is unchanged.
* **Overdue counting is a separate step from rendering.** `reviewOverdue` runs when the morning message is sent and counts each morning once per date; `morningTaskLine` only reads. Showing the morning, `/up` or `/plan` any number of times never advances the count.
* **Evening lines are not changed.** A task being asked about on morning 3 still shows in the evening recap until it is closed on morning 4.
* **`question` replaced the placeholder replies for real.** `/sleep` and `/protein` now call the same renderers (`renderSleep`, `renderProteinDay`), so a question and its command cannot differ.
* **Not built:** a snooze or reschedule of a date-only task resets nothing (there is no such action for tasks); if you want it, "move it to Friday" would be a new op.
* **Verified live (Gemini flash-lite):** seven question phrases (status, gym log, protein, sleep, reminders, "yesterday", and `protein 26` still an add).

