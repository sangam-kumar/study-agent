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
:root{--bg:#f6f7f9;--card:#fff;--ink:#14161a;--muted:#5b6470;--line:#e3e6ea;--accent:#2f6fed;--ok:#1f8f4e;--warn:#c27a00;--bad:#c93b3b;--bar:#dfe6f7}
@media (prefers-color-scheme:dark){:root{--bg:#0f1114;--card:#171a1f;--ink:#e8eaee;--muted:#9aa3ae;--line:#272c33;--accent:#6b9bff;--ok:#4cc582;--warn:#e0a640;--bad:#ef6b6b;--bar:#26324d}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
header{position:sticky;top:0;background:var(--bg);border-bottom:1px solid var(--line);padding:.6rem 1rem;display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;justify-content:space-between;z-index:1}
h1{font-size:1.05rem;margin:0}
nav{display:flex;gap:.4rem;align-items:center}
button{font:inherit;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:.5rem;padding:.3rem .7rem;cursor:pointer}
button[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:#fff}
main{max-width:64rem;margin:0 auto;padding:1rem;display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(18rem,100%),1fr))}
section{background:var(--card);border:1px solid var(--line);border-radius:.75rem;padding:.9rem 1rem}
section.wide{grid-column:1/-1}
h2{font-size:.8rem;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:0 0 .5rem}
ul{list-style:none;margin:0;padding:0}
li{padding:.2rem 0;display:flex;gap:.5rem;align-items:baseline;flex-wrap:wrap}
.muted{color:var(--muted)}.ok{color:var(--ok)}.warn{color:var(--warn)}.bad{color:var(--bad)}
.big{font-size:1.6rem;font-weight:600}
.meter{position:relative;height:.7rem;background:var(--bar);border-radius:.4rem;margin:.4rem 0;overflow:hidden}
.meter>i{position:absolute;inset:0 auto 0 0;background:var(--accent);border-radius:.4rem}
.meter>b{position:absolute;top:0;bottom:0;width:2px;background:var(--ink);opacity:.45}
.days{display:grid;gap:.5rem;grid-template-columns:repeat(auto-fit,minmax(8rem,1fr))}
.day{border:1px solid var(--line);border-radius:.6rem;padding:.5rem .6rem}
.day.today{border-color:var(--accent)}
.tag{display:inline-block;font-size:.75rem;border:1px solid var(--line);border-radius:1rem;padding:0 .45rem;margin-right:.25rem}
.cov{display:grid;grid-template-columns:5.5rem 1fr 3rem;gap:.5rem;align-items:center;margin:.2rem 0}
.cov .meter{margin:0}
</style>
</head>
<body>
<header>
  <h1 id="title">Study</h1>
  <nav>
    <button id="prev" aria-label="Previous">&lsaquo;</button>
    <button id="today-btn" aria-pressed="true">Today</button>
    <button id="week-btn" aria-pressed="false">Week</button>
    <button id="next" aria-label="Next">&rsaquo;</button>
  </nav>
</header>
<main id="app"><p class="muted">Loading</p></main>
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
  function card(heading, wide) {
    var s = el("section", wide ? "wide" : "");
    s.appendChild(el("h2", "", heading));
    return s;
  }
  function li(parent, text, cls) { var l = el("li"); l.appendChild(el("span", cls || "", text)); parent.appendChild(l); return l; }
  function meter(value, max, markers) {
    var m = el("div", "meter");
    var fill = el("i"); fill.style.width = Math.max(0, Math.min(100, (value / max) * 100)) + "%"; m.appendChild(fill);
    (markers || []).forEach(function (x) { var b = el("b"); b.style.left = Math.min(100, (x / max) * 100) + "%"; m.appendChild(b); });
    return m;
  }
  var STATUS = { done: "done", planned: "to do", skipped: "skipped", dropped: "dropped" };
  function when(iso) { var d = new Date(iso); return d.toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }); }

  function renderToday(d) {
    title.textContent = d.label + (d.locked ? " (locked)" : " (draft)");
    app.textContent = "";

    var plan = card("Plan");
    var pl = el("ul");
    if (d.plan.length === 0) li(pl, "Nothing planned.", "muted");
    d.plan.forEach(function (i) {
      var l = li(pl, (i.status === "done" ? "✓ " : "• ") + i.title, i.status === "done" ? "ok" : "");
      if (i.status !== "done") l.appendChild(el("span", "muted", STATUS[i.status] || i.status));
    });
    plan.appendChild(pl); app.appendChild(plan);

    var train = card("Training");
    var tl = el("ul");
    if (d.training.session) {
      li(tl, d.training.session.title, "");
      d.training.session.exercises.forEach(function (e) { li(tl, e.name + " × " + e.sets + " sets", "muted"); });
    }
    d.training.activities.forEach(function (a) {
      li(tl, (a.kind === "run" ? "Run" : "CrossFit") + (a.distance_km ? " " + a.distance_km + " km" : "") + (a.duration_min ? " " + Math.round(a.duration_min) + " min" : ""), "");
    });
    if (!d.training.session && d.training.activities.length === 0) li(tl, "Nothing logged yet.", "muted");
    train.appendChild(tl); app.appendChild(train);

    var p = d.protein;
    var pr = card("Protein");
    var state = p.total === 0 ? "nothing logged" : p.total < p.floor ? (p.floor - p.total) + " g to the minimum" : p.total <= p.ceiling ? "in your band" : "above the ceiling";
    pr.appendChild(el("div", "big " + (p.total >= p.floor && p.total <= p.ceiling ? "ok" : ""), p.total + " g"));
    pr.appendChild(el("div", "muted", "aim " + p.floor + "–" + p.ceiling + " g, " + state));
    pr.appendChild(meter(p.total, Math.max(p.ceiling * 1.15, p.total), [p.floor, p.ceiling]));
    var pe = el("ul");
    p.entries.forEach(function (e) { li(pe, e.label + " " + (e.grams >= 0 ? "+" : "") + e.grams, "muted"); });
    pr.appendChild(pe); app.appendChild(pr);

    var rem = card("Reminders and tasks");
    var rl = el("ul");
    d.reminders.upcoming.forEach(function (r) { li(rl, r.text, "").appendChild(el("span", "muted", when(r.at))); });
    d.reminders.tasks.forEach(function (t) { li(rl, t.text, t.overdue ? "warn" : "").appendChild(el("span", "muted", (t.overdue ? "overdue, " : "by ") + t.due)); });
    if (!d.reminders.upcoming.length && !d.reminders.tasks.length) li(rl, "Nothing open.", "muted");
    rem.appendChild(rl); app.appendChild(rem);

    if (d.sleep) { var sl = card("Sleep"); sl.appendChild(el("div", "big", d.sleep.hours + " h")); sl.appendChild(el("div", "muted", "the night before")); app.appendChild(sl); }
  }

  function renderWeek(w) {
    title.textContent = "Week of " + w.days[0].label;
    app.textContent = "";

    var days = card("Days", true);
    var g = el("div", "days");
    w.days.forEach(function (d) {
      var c = el("div", "day" + (d.date === w.today ? " today" : ""));
      c.appendChild(el("strong", "", d.label));
      c.appendChild(el("div", "muted", "plan " + d.plan.done + "/" + d.plan.total));
      c.appendChild(el("div", "muted", d.protein === null ? "protein –" : "protein " + d.protein + " g"));
      var t = el("div");
      d.trained.forEach(function (k) { t.appendChild(el("span", "tag", k)); });
      c.appendChild(t); g.appendChild(c);
    });
    days.appendChild(g); app.appendChild(days);

    var f = w.fitness;
    var fit = card("Fitness");
    var fl = el("ul");
    li(fl, "Lifts " + f.lifts.done + (f.lifts.goal ? " of " + f.lifts.goal : "") + (f.lifts.floor ? " (at least " + f.lifts.floor + ")" : ""), f.lifts.floor && f.lifts.done < f.lifts.floor ? "warn" : "");
    li(fl, "Mobility " + f.mobility.done + (f.mobility.goal ? " of " + f.mobility.goal : ""), "");
    li(fl, "Runs " + f.runs.count + (f.runs.km ? " (" + f.runs.km + " km)" : ""), "");
    li(fl, "CrossFit " + f.crossfit, "");
    fit.appendChild(fl); app.appendChild(fit);

    var cov = card("Coverage");
    w.coverage.forEach(function (c) {
      var row = el("div", "cov");
      row.appendChild(el("span", "", c.group));
      row.appendChild(meter(c.days_since === null ? 21 : Math.min(c.days_since, 21), 21));
      row.appendChild(el("span", "muted", c.days_since === null ? "never" : c.days_since + " d"));
      cov.appendChild(row);
    });
    if (w.next_split) cov.appendChild(el("p", "muted", "Next suggested: " + w.next_split));
    app.appendChild(cov);

    var p = w.protein;
    var pr = card("Protein");
    pr.appendChild(el("div", "big", p.avg === null ? "–" : p.avg + " g"));
    pr.appendChild(el("div", "muted", "average over " + p.days_logged + " day" + (p.days_logged === 1 ? "" : "s") + ", " + p.days_in_band + " in the " + p.floor + "–" + p.ceiling + " g band"));
    app.appendChild(pr);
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

  document.getElementById("today-btn").onclick = function () { view = "today"; load(); };
  document.getElementById("week-btn").onclick = function () { view = "week"; load(); };
  document.getElementById("prev").onclick = function () { shiftDate(view === "week" ? -7 : -1); load(); };
  document.getElementById("next").onclick = function () { shiftDate(view === "week" ? 7 : 1); load(); };
  load();
})();
</script>
</body>
</html>`;
}
