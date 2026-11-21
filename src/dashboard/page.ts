// The dashboard page: one self-contained HTML document. Data is written into it with textContent only (never innerHTML),
// the CSP allows only this document's own nonce'd script and style, and nothing is loaded from elsewhere.

export function renderPage(nonce: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Study</title>
<style nonce="${nonce}">
:root{--bg:#f5f6f8;--card:#fff;--ink:#14161a;--muted:#5b6470;--line:#e3e6ea;--accent:#2f6fed;--ok:#1f8f4e;--warn:#b86e00;--bad:#c93b3b;--bar:#e3e9f8;
--fitness:#2f6fed;--study:#7a4fd6;--reading:#1f8f7a;--personal:#8a6a2f}
@media (prefers-color-scheme:dark){:root{--bg:#0e1013;--card:#171a1f;--ink:#e8eaee;--muted:#9aa3ae;--line:#272c33;--accent:#6b9bff;--ok:#4cc582;--warn:#e0a640;--bad:#ef6b6b;--bar:#26324d;
--fitness:#6b9bff;--study:#b08cff;--reading:#4cc5ae;--personal:#d4b06a}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
header{position:sticky;top:0;background:var(--bg);border-bottom:1px solid var(--line);padding:.6rem 1rem;z-index:2}
.bar{max-width:64rem;margin:0 auto;display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;justify-content:space-between}
h1{font-size:1.1rem;margin:0;display:flex;gap:.5rem;align-items:center;flex-wrap:wrap}
nav{display:flex;gap:.35rem;align-items:center}
button{font:inherit;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:.5rem;padding:.3rem .7rem;cursor:pointer}
button[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:#fff}
button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.intro{max-width:64rem;margin:0 auto;padding:.6rem 1rem 0;color:var(--muted);font-size:.85rem}
main{max-width:64rem;margin:0 auto;padding:.8rem 1rem 2rem;display:grid;gap:.9rem;grid-template-columns:repeat(auto-fit,minmax(min(19rem,100%),1fr))}
section{background:var(--card);border:1px solid var(--line);border-radius:.75rem;padding:.85rem 1rem}
section.wide{grid-column:1/-1}
section.attn{border-color:var(--warn)}
h2{font-size:.78rem;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:0 0 .15rem}
.sub{color:var(--muted);font-size:.82rem;margin:0 0 .55rem}
ul{list-style:none;margin:0;padding:0}
li{padding:.22rem 0;display:flex;gap:.5rem;align-items:baseline;flex-wrap:wrap}
.muted{color:var(--muted)}.ok{color:var(--ok)}.warn{color:var(--warn)}.bad{color:var(--bad)}
.big{font-size:1.7rem;font-weight:650;line-height:1.1}
.tiles{grid-column:1/-1;display:grid;gap:.9rem;grid-template-columns:repeat(auto-fit,minmax(min(12rem,100%),1fr))}
.tile{background:var(--card);border:1px solid var(--line);border-radius:.75rem;padding:.75rem 1rem}
.tile .lbl{color:var(--muted);font-size:.8rem}
.meter{position:relative;height:.65rem;background:var(--bar);border-radius:.4rem;margin:.45rem 0 .15rem;overflow:hidden}
.meter>i{position:absolute;inset:0 auto 0 0;background:var(--accent);border-radius:.4rem}
.meter>b{position:absolute;top:0;bottom:0;width:2px;background:var(--ink);opacity:.5}
.lane{font-size:.72rem;font-weight:650;letter-spacing:.04em;text-transform:uppercase;margin:.55rem 0 .1rem}
.lane.fitness{color:var(--fitness)}.lane.study{color:var(--study)}.lane.reading{color:var(--reading)}.lane.personal{color:var(--personal)}
.tag{display:inline-block;font-size:.72rem;border:1px solid var(--line);border-radius:1rem;padding:0 .45rem;color:var(--muted)}
.tag.hit{border-color:var(--ok);color:var(--ok)}
.days{display:grid;gap:.5rem;grid-template-columns:repeat(auto-fit,minmax(8.2rem,1fr))}
.day{border:1px solid var(--line);border-radius:.6rem;padding:.5rem .6rem;font-size:.9rem}
.day.today{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent) inset}
.day.future{opacity:.62}
.day strong{display:block}
.chip{display:inline-block;font-size:.72rem;border-radius:.4rem;padding:0 .35rem;margin:.1rem .2rem 0 0;border:1px solid currentColor}
.chip.fitness{color:var(--fitness)}.chip.study{color:var(--study)}.chip.reading{color:var(--reading)}.chip.personal{color:var(--personal)}
.cov{display:grid;grid-template-columns:5.5rem 1fr 3.4rem;gap:.5rem;align-items:center;margin:.15rem 0}
.cov .meter{margin:0}
.next{margin:.6rem 0 0;padding:.5rem .7rem;border-radius:.6rem;background:var(--bar)}
.empty{color:var(--muted);font-style:italic}
footer{max-width:64rem;margin:0 auto;padding:0 1rem 2rem;color:var(--muted);font-size:.8rem}
</style>
</head>
<body>
<header>
  <div class="bar">
    <h1 id="title">Study</h1>
    <nav>
      <button id="prev" aria-label="Previous">&lsaquo;</button>
      <button id="today-btn" aria-pressed="true">Today</button>
      <button id="week-btn" aria-pressed="false">Week</button>
      <button id="next" aria-label="Next">&rsaquo;</button>
    </nav>
  </div>
</header>
<div class="intro" id="intro">A read-only view of what the bot knows. To change anything, message the bot.</div>
<main id="app"><p class="muted">Loading</p></main>
<footer>Today shows one day at a time (use the arrows for other days). Week shows Monday to Sunday with your goals.</footer>
<script nonce="${nonce}">
(function () {
  var app = document.getElementById("app");
  var title = document.getElementById("title");
  var view = "today";
  var date = null;

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function card(heading, sub, cls) {
    var s = el("section", cls || "");
    s.appendChild(el("h2", "", heading));
    if (sub) s.appendChild(el("p", "sub", sub));
    return s;
  }
  function li(parent, text, cls) { var l = el("li"); l.appendChild(el("span", cls || "", text)); parent.appendChild(l); return l; }
  function meter(value, max, markers) {
    var m = el("div", "meter");
    var fill = el("i"); fill.style.width = Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0)) + "%"; m.appendChild(fill);
    (markers || []).forEach(function (x) { var b = el("b"); b.style.left = Math.min(100, (x / max) * 100) + "%"; m.appendChild(b); });
    return m;
  }
  function tile(label, big, note, bigCls) {
    var t = el("div", "tile");
    t.appendChild(el("div", "lbl", label));
    t.appendChild(el("div", "big " + (bigCls || ""), big));
    if (note) t.appendChild(el("div", "muted", note));
    return t;
  }
  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }
  var LANE = { fitness: "Fitness", study: "Study", reading: "Reading", personal: "Personal" };
  var STATE = { planned: "to do", skipped: "skipped", dropped: "dropped" };
  var KIND = { lift: "lift", mobility: "mobility", run: "run", crossfit: "CrossFit" };
  function when(iso) { return new Date(iso).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }); }

  function renderToday(d) {
    var status = d.when === "today" ? (d.locked ? "locked" : "draft") : d.when === "past" ? "past day" : "planned ahead";
    title.textContent = "";
    title.appendChild(el("span", "", d.label));
    title.appendChild(el("span", "tag", status));
    app.textContent = "";

    var tiles = el("div", "tiles");
    var s = d.summary;
    var t1 = tile("Plan", s.plan.done + " / " + s.plan.total, s.plan.total === 0 ? "nothing planned" : "done", s.plan.total > 0 && s.plan.done === s.plan.total ? "ok" : "");
    t1.appendChild(meter(s.plan.done, Math.max(1, s.plan.total)));
    tiles.appendChild(t1);
    var t2 = tile("Protein", s.protein.total + " g", "of at least " + s.protein.floor + " g", s.protein.total >= s.protein.floor ? "ok" : "");
    t2.appendChild(meter(s.protein.total, Math.max(d.protein.ceiling * 1.15, s.protein.total), [d.protein.floor, d.protein.ceiling]));
    tiles.appendChild(t2);
    var t3 = tile("Training", s.trained.length ? s.trained.map(function (k) { return KIND[k] || k; }).join(" + ") : "none", s.trained.length ? "logged" : "nothing logged", s.trained.length ? "ok" : "");
    tiles.appendChild(t3);
    app.appendChild(tiles);

    if (d.attention.length) {
      var at = card("Needs attention", "What is open or behind right now.", "wide attn");
      var al = el("ul");
      d.attention.forEach(function (a) { li(al, "• " + a.text, a.kind === "task" ? "warn" : ""); });
      at.appendChild(al); app.appendChild(at);
    }

    var plan = card("Plan", d.plan.length ? "Grouped by area. Say 'done with ...' or 'skip ...' to the bot." : null);
    if (d.plan.length === 0) plan.appendChild(el("p", "empty", "Nothing planned. Tell the bot: add call mom."));
    ["fitness", "study", "reading", "personal"].forEach(function (lane) {
      var items = d.plan.filter(function (i) { return i.lane === lane; });
      if (!items.length) return;
      plan.appendChild(el("div", "lane " + lane, LANE[lane]));
      var pl = el("ul");
      items.forEach(function (i) {
        var l = li(pl, (i.status === "done" ? "✓ " : "○ ") + i.title, i.status === "done" ? "ok" : "");
        if (i.status !== "done") l.appendChild(el("span", "tag", STATE[i.status] || i.status));
        if (i.optional) l.appendChild(el("span", "tag", "optional"));
      });
      plan.appendChild(pl);
    });
    app.appendChild(plan);

    var hasTraining = d.training.session || d.training.activities.length;
    var train = card("Training", hasTraining ? null : "Log with e.g. bench 20x10, or: 5 km run in 32 minutes.");
    var tl = el("ul");
    if (d.training.session) {
      li(tl, d.training.session.title, "");
      d.training.session.exercises.forEach(function (e) { li(tl, e.name + " × " + plural(e.sets, "set"), "muted"); });
    }
    d.training.activities.forEach(function (a) {
      li(tl, (a.kind === "run" ? "Run" : "CrossFit") + (a.distance_km ? " " + a.distance_km + " km" : "") + (a.duration_min ? " " + Math.round(a.duration_min) + " min" : ""), "");
    });
    if (!hasTraining) li(tl, "Nothing logged for this day.", "empty");
    train.appendChild(tl); app.appendChild(train);

    var p = d.protein;
    var pr = card("Protein", "Aim " + p.floor + "–" + p.ceiling + " g a day. Say 'whey' or 'protein 26' to add.");
    var state = p.total === 0 ? "nothing logged" : p.total < p.floor ? (p.floor - p.total) + " g to the minimum" : p.total <= p.ceiling ? "in your band" : "above the ceiling";
    pr.appendChild(el("div", "big " + (p.total >= p.floor && p.total <= p.ceiling ? "ok" : ""), p.total + " g"));
    pr.appendChild(el("div", "muted", state));
    pr.appendChild(meter(p.total, Math.max(p.ceiling * 1.15, p.total), [p.floor, p.ceiling]));
    var pe = el("ul");
    p.entries.forEach(function (e) { li(pe, e.label + " " + (e.grams >= 0 ? "+" : "") + e.grams + " g", "muted"); });
    pr.appendChild(pe); app.appendChild(pr);

    var prog = card("Progress", "Where each study list and book stands.");
    if (!d.progress.study.length && !d.progress.reading.length) prog.appendChild(el("p", "empty", "No study lists or books yet."));
    d.progress.study.forEach(function (x) {
      var row = el("div");
      row.appendChild(el("div", "", x.list + " · " + x.done + " / " + x.total + (x.finished ? " (finished)" : "")));
      row.appendChild(meter(x.done, Math.max(1, x.total)));
      if (x.next) row.appendChild(el("div", "muted", "next: " + x.next));
      prog.appendChild(row);
    });
    if (d.progress.reading.length) {
      prog.appendChild(el("div", "lane reading", "Reading now"));
      var rl2 = el("ul");
      d.progress.reading.forEach(function (r) { var l = li(rl2, r.title + (r.author ? " — " + r.author : ""), ""); l.appendChild(el("span", "tag", r.state === "sampling" ? "trying it" : r.state)); });
      prog.appendChild(rl2);
    }
    app.appendChild(prog);

    var rem = card("Reminders and tasks", "Say 'remind me ...' to add one.");
    var rl = el("ul");
    d.reminders.upcoming.forEach(function (r) { li(rl, r.text, "").appendChild(el("span", "muted", when(r.at))); });
    d.reminders.tasks.forEach(function (t) {
      li(rl, t.text, t.overdue ? "warn" : "").appendChild(el("span", t.overdue ? "tag" : "muted", t.overdue ? plural(t.days_overdue, "day") + " overdue" : "by " + t.due));
    });
    if (!d.reminders.upcoming.length && !d.reminders.tasks.length) li(rl, "Nothing open.", "empty");
    rem.appendChild(rl); app.appendChild(rem);

    if (d.sleep) { var sl = card("Sleep", "The night before."); sl.appendChild(el("div", "big", d.sleep.hours + " h")); app.appendChild(sl); }
  }

  function renderWeek(w) {
    title.textContent = "";
    title.appendChild(el("span", "", "Week of " + w.days[0].label));
    app.textContent = "";

    var tiles = el("div", "tiles");
    var f = w.fitness;
    var lifts = tile("Lifts", f.lifts.done + (f.lifts.goal ? " / " + f.lifts.goal : ""), f.lifts.floor ? "at least " + f.lifts.floor + " a week" : "", f.lifts.floor && f.lifts.done >= f.lifts.floor ? "ok" : "");
    lifts.appendChild(meter(f.lifts.done, Math.max(1, f.lifts.goal || f.lifts.floor || f.lifts.done), f.lifts.floor ? [f.lifts.floor] : []));
    tiles.appendChild(lifts);
    var mob = tile("Mobility", f.mobility.done + (f.mobility.goal ? " / " + f.mobility.goal : ""), f.mobility.floor ? "at least " + f.mobility.floor + " a week" : "", f.mobility.floor && f.mobility.done >= f.mobility.floor ? "ok" : "");
    mob.appendChild(meter(f.mobility.done, Math.max(1, f.mobility.goal || f.mobility.floor || f.mobility.done), f.mobility.floor ? [f.mobility.floor] : []));
    tiles.appendChild(mob);
    tiles.appendChild(tile("Runs and CrossFit", f.runs.count + " + " + f.crossfit, f.runs.km ? f.runs.km + " km run" : "runs + CrossFit sessions"));
    var p = w.protein;
    var prot = tile("Protein", p.days_in_band + " / " + p.days_logged, p.days_logged ? "days in the " + p.floor + "–" + p.ceiling + " g band (avg " + p.avg + " g)" : "nothing logged this week", p.days_logged && p.days_in_band === p.days_logged ? "ok" : "");
    tiles.appendChild(prot);
    app.appendChild(tiles);

    var days = card("Days", "Each day: plan done of planned, by area. Past days show what was logged; later days are only planned.", "wide");
    var g = el("div", "days");
    w.days.forEach(function (d) {
      var c = el("div", "day " + d.when);
      c.appendChild(el("strong", "", d.label + (d.when === "today" ? " (today)" : "")));
      if (d.plan.total === 0) c.appendChild(el("div", "muted", "nothing planned"));
      else c.appendChild(el("div", d.when === "future" ? "muted" : "", d.when === "future" ? plural(d.plan.total, "item") + " planned" : d.plan.done + " of " + d.plan.total + " done"));
      var chips = el("div");
      d.lanes.forEach(function (l) { chips.appendChild(el("span", "chip " + l.lane, (LANE[l.lane] || l.lane).slice(0, 3).toLowerCase() + " " + (d.when === "future" ? l.total : l.done + "/" + l.total))); });
      c.appendChild(chips);
      if (d.when !== "future") c.appendChild(el("div", "muted", d.protein === null ? "no protein logged" : "protein " + d.protein + " g"));
      var t = el("div");
      d.trained.forEach(function (k) { t.appendChild(el("span", "tag hit", KIND[k] || k)); });
      c.appendChild(t); g.appendChild(c);
    });
    days.appendChild(g); app.appendChild(days);

    var cov = card("Muscle coverage", "Days since each group was last trained. A longer bar means more overdue.");
    w.coverage.forEach(function (c) {
      var row = el("div", "cov");
      row.appendChild(el("span", "", c.group));
      row.appendChild(meter(c.days_since === null ? 21 : Math.min(c.days_since, 21), 21));
      row.appendChild(el("span", "muted", c.days_since === null ? "never" : c.days_since + " d"));
      cov.appendChild(row);
    });
    if (w.next_split) cov.appendChild(el("div", "next", "Next gym day suggestion: " + w.next_split));
    app.appendChild(cov);
  }

  function shiftDate(days) {
    var base = date ? new Date(date + "T00:00:00Z") : new Date();
    base.setUTCDate(base.getUTCDate() + days);
    date = base.toISOString().slice(0, 10);
  }

  function load() {
    document.getElementById("today-btn").setAttribute("aria-pressed", String(view === "today"));
    document.getElementById("week-btn").setAttribute("aria-pressed", String(view === "week"));
    fetch("/api/dash/" + view + (date ? "?date=" + date : ""), { credentials: "same-origin" })
      .then(function (r) {
        if (r.status === 401) { app.textContent = ""; app.appendChild(el("p", "bad", "Signed out. Send /dashboard to the bot for a new link.")); throw new Error("401"); }
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (j) { if (view === "today") renderToday(j.data); else renderWeek(j.data); })
      .catch(function (e) { if (String(e.message) !== "401") { app.textContent = ""; app.appendChild(el("p", "bad", "Could not load: " + e.message)); } });
  }

  document.getElementById("today-btn").onclick = function () { view = "today"; date = null; load(); };
  document.getElementById("week-btn").onclick = function () { view = "week"; load(); };
  document.getElementById("prev").onclick = function () { shiftDate(view === "week" ? -7 : -1); load(); };
  document.getElementById("next").onclick = function () { shiftDate(view === "week" ? 7 : 1); load(); };
  load();
})();
</script>
</body>
</html>`;
}
