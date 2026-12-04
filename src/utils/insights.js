// ── Insights: definitions, patterns and findings (Insights page) ───────────────
// Pure helpers — no React / Firebase. Inputs are data the app already has:
//   trend       — fetchWikiTrend() rows (whole wiki, per month)
//   topByMonth  — Map(month → fetchTopEditors() list)
//   reports     — saved monthly contributor reports (community members)
//   participants / registrations / forms / events (contributorEvents)
// Correlations use Pearson's r. With few months / people the result says
// "too few to be sure" instead of claiming a pattern; links are described as
// "linked to", never "caused by".

import { normalizeUsername, userKey, isEditing, shiftMonth, reportScope, DEFAULT_WIKI } from "./wikiContribs";
import { personKey } from "./participantPeople";
import { participantMonth } from "./grantScope";
import { ACTIVE_MIN_EDITS } from "./wikiStats";
import { monthlyNews } from "./monthlyNews";

export const MIN_MONTHS = 10;
export const MIN_PEOPLE = 20;
export const STILL_AFTER = 3;   // "still editing 3+ months after their first event"

const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTHS_SW = ["Januari", "Februari", "Machi", "Aprili", "Mei", "Juni", "Julai", "Agosti", "Septemba", "Oktoba", "Novemba", "Desemba"];
export function monthText(month, lang = "en") {
  if (!month) return "";
  const [y, m] = month.split("-").map(Number);
  return `${(lang === "sw" ? MONTHS_SW : MONTHS_EN)[m - 1]} ${y}`;
}

const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);
const fmt = (v) => Number(v || 0).toLocaleString("en-GB");

// Months from start to end inclusive ("YYYY-MM").
export function monthsBetween(start, end) {
  const out = [];
  for (let m = start; m && end && m <= end && out.length < 600; m = shiftMonth(m, 1)) out.push(m);
  return out;
}

// ── Statistics ────────────────────────────────────────────────────────────────

// Pearson correlation; null when there are < 3 pairs or one side never changes.
export function pearson(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  const mx = xs.slice(0, n).reduce((s, v) => s + v, 0) / n;
  const my = ys.slice(0, n).reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx, dy = ys[i] - my;
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
  }
  if (!sxx || !syy) return null;
  return sxy / Math.sqrt(sxx * syy);
}

export const STRENGTHS = {
  strong: { en: "Strong link",       sw: "Uhusiano mkubwa",          badge: "badge-green" },
  some:   { en: "Some link",         sw: "Uhusiano kiasi",           badge: "badge-blue" },
  none:   { en: "No clear link",     sw: "Hakuna uhusiano wa wazi",  badge: "badge-gray" },
  few:    { en: "Too few to be sure", sw: "Data haitoshi bado",      badge: "badge-amber" },
  flat:   { en: "Can't tell yet",    sw: "Bado haijulikani",         badge: "badge-amber" },
};

export function strengthOf(r, n, min) {
  if (n < min) return "few";
  if (r === null || r === undefined) return "flat";   // one figure never changed
  const a = Math.abs(r);
  if (a >= 0.5) return "strong";
  if (a >= 0.3) return "some";
  return "none";
}

function median(values) {
  const v = [...values].sort((a, b) => a - b);
  if (!v.length) return 0;
  const h = Math.floor(v.length / 2);
  return v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2;
}

// Months whose value is far from the rest (modified z-score > 3.5).
export function unusualMonths(rows, key) {
  const vals = rows.map(r => Number(r[key]) || 0);
  if (vals.length < 4) return [];
  const med = median(vals);
  const mad = median(vals.map(v => Math.abs(v - med)));
  if (!mad) return [];
  return rows.filter(r => Math.abs(0.6745 * ((Number(r[key]) || 0) - med) / mad) > 3.5).map(r => r.month);
}

// ── Who edited when ───────────────────────────────────────────────────────────
// Map(month → { editing: Set(userKey), active: Set, articles: Map(userKey → n) })
// from saved whole-wiki reports of `wiki` (community members) plus the
// month's top editors lists (anyone, so non-members are seen too).
export function wikiActivity({ reports = [], topByMonth = new Map(), wiki = DEFAULT_WIKI } = {}) {
  const out = new Map();
  const get = (m) => {
    if (!out.has(m)) out.set(m, { editing: new Set(), active: new Set(), articles: new Map() });
    return out.get(m);
  };
  for (const r of reports) {
    if ((r.wiki || DEFAULT_WIKI) !== wiki || reportScope(r) !== "all" || !r.month) continue;
    const a = get(r.month);
    for (const row of r.rows || []) {
      const k = userKey(row.username);
      if (!k) continue;
      a.articles.set(k, Math.max(a.articles.get(k) || 0, Number(row.articles) || 0));
      if (isEditing(row)) a.editing.add(k);
      if (row.active) a.active.add(k);
    }
  }
  for (const [m, list] of topByMonth) {
    const a = get(m);
    for (const t of list || []) if (t.edits > 0) a.editing.add(userKey(t.username));
  }
  return out;
}

// Events per month: dashboard events running that month + registration forms
// dated that month that aren't linked to a dashboard event (no double count).
export function eventsByMonth({ forms = [], events = [] } = {}) {
  const out = new Map();
  const add = (m) => out.set(m, (out.get(m) || 0) + 1);
  const linked = new Set(events.flatMap(e => e.formIds || []));
  for (const e of events) {
    const s = (e.start || "").slice(0, 7), en = (e.end || e.start || "").slice(0, 7);
    if (s) monthsBetween(s, en < s ? s : en).forEach(add);
  }
  for (const f of forms) {
    const m = (f.date || "").slice(0, 7);
    if (m && !linked.has(f.id)) add(m);
  }
  return out;
}

// One entry per person who took part in an event:
// { key, username, gender, isNew, firstMonth, events: Set, attended: Set }
export function peopleJourneys({ participants = [], registrations = [], forms = [], events = [], inPeriod = () => true } = {}) {
  const formMonth = new Map(forms.map(f => [f.id, (f.date || "").slice(0, 7)]));
  const absent = new Set(registrations.filter(r => r.attendance === "absent").map(r => `${r.formId}|${personKey(r)}`));
  const people = new Map();
  const touch = (key, month, ev, wasThere, p = {}) => {
    if (!month || !inPeriod(month)) return;
    let x = people.get(key);
    if (!x) people.set(key, (x = { key, username: "", gender: "", isNew: false, firstMonth: month, events: new Set(), attended: new Set() }));
    const u = normalizeUsername(p.wikimediaUsername);
    if (u && !x.username) x.username = u;
    if (!x.gender && p.gender) x.gender = String(p.gender);
    if (p.isNew) x.isNew = true;
    if (month < x.firstMonth) x.firstMonth = month;
    x.events.add(ev);
    if (wasThere) x.attended.add(ev);
  };
  for (const p of participants) {
    const formId = p.formId || p.registeredViaForm || "";
    const key = personKey(p);
    touch(key, (formId && formMonth.get(formId)) || participantMonth(p), formId || p.programId || `record:${p.id}`,
      !(formId && absent.has(`${formId}|${key}`)), p);
  }
  // People who joined a dashboard event (enrolled = took part).
  for (const e of events) {
    for (const raw of e.participants || []) {
      const u = normalizeUsername(raw);
      if (u) touch(`u:${u.toLowerCase()}`, (e.start || "").slice(0, 7), `event:${e.id || e.slug}`, true, { wikimediaUsername: u });
    }
  }
  return [...people.values()];
}

const editedIn = (activity, key, month) => !!activity.get(month)?.editing.has(key);
function editedFrom(activity, key, from, to) {
  for (const [m, a] of activity) if (m >= from && m <= to && a.editing.has(key)) return true;
  return false;
}

// ── Growth funnel: event → editor ─────────────────────────────────────────────
export function growthFunnel(people, activity, lastMonth) {
  const attended = people.filter(p => p.attended.size);
  const withUser = attended.filter(p => p.username);
  const k = (p) => userKey(p.username);
  const edited = withUser.filter(p => editedFrom(activity, k(p), p.firstMonth, shiftMonth(p.firstMonth, 1)));
  const observable = withUser.filter(p => shiftMonth(p.firstMonth, STILL_AFTER) <= lastMonth);
  const still = observable.filter(p => editedFrom(activity, k(p), shiftMonth(p.firstMonth, STILL_AFTER), lastMonth));
  const active = withUser.filter(p => [...activity].some(([m, a]) => m >= p.firstMonth && a.active.has(k(p))));
  return {
    steps: [
      { id: "took",     en: "Took part in an event",            sw: "Walishiriki tukio",                  count: people.length },
      { id: "attended", en: "Attended (not marked absent)",     sw: "Walihudhuria",                       count: attended.length },
      { id: "username", en: "Have a Wikipedia username",        sw: "Wana jina la mtumiaji la Wikipedia", count: withUser.length },
      { id: "edited",   en: "Edited in the event month or the next", sw: "Walihariri mwezi wa tukio au unaofuata", count: edited.length },
      { id: "still",    en: `Still editing ${STILL_AFTER}+ months later`, sw: `Bado wanahariri baada ya miezi ${STILL_AFTER}+`, count: still.length, of: observable.length },
      { id: "active",   en: "Reached the active contributor level", sw: "Walifikia kiwango cha mchangiaji hai", count: active.length },
    ],
    observable, still, withUser,
  };
}

// ── Our share of the whole wiki ───────────────────────────────────────────────
export function shareByMonth(trend, topByMonth, memberKeys) {
  return trend.filter(r => topByMonth.has(r.month)).map(r => {
    const top = topByMonth.get(r.month) || [];
    const members = top.filter(t => memberKeys.has(userKey(t.username)));
    const activeMembers = members.filter(t => t.edits >= ACTIVE_MIN_EDITS).length;
    const memberEdits = members.reduce((s, t) => s + t.edits, 0);
    return {
      month: r.month, active: r.active, activeMembers, edits: r.edits, memberEdits,
      otherEdits: Math.max(0, r.edits - memberEdits),
      peoplePct: pct(activeMembers, r.active), editsPct: pct(memberEdits, r.edits),
    };
  });
}

// ── Patterns (correlations) ───────────────────────────────────────────────────
const TEXT = {
  eventsActive: {
    title: { en: "Our events and active editors on the wiki", sw: "Matukio yetu na wahariri hai kwenye wiki" },
    x: "Our events that month", y: "Active editors (5+ edits)",
    pos:  { en: "Months with more of our events had more active editors on Swahili Wikipedia", sw: "Miezi yenye matukio mengi zaidi ya jamii yetu ilikuwa na wahariri hai wengi zaidi kwenye Wikipedia ya Kiswahili" },
    neg:  { en: "Months with more of our events had fewer active editors on Swahili Wikipedia", sw: "Miezi yenye matukio mengi zaidi ya jamii yetu ilikuwa na wahariri hai wachache zaidi kwenye Wikipedia ya Kiswahili" },
    none: { en: "The number of our events in a month did not clearly match the number of active editors", sw: "Idadi ya matukio yetu kwa mwezi haikuonyesha uhusiano wa wazi na idadi ya wahariri hai" },
  },
  eventsAccounts: {
    title: { en: "Our events and new accounts on the wiki", sw: "Matukio yetu na akaunti mpya kwenye wiki" },
    x: "Our events that month", y: "New accounts",
    pos:  { en: "Months with more of our events had more new accounts on Swahili Wikipedia", sw: "Miezi yenye matukio mengi zaidi ya jamii yetu ilikuwa na akaunti mpya nyingi zaidi kwenye Wikipedia ya Kiswahili" },
    neg:  { en: "Months with more of our events had fewer new accounts on Swahili Wikipedia", sw: "Miezi yenye matukio mengi zaidi ya jamii yetu ilikuwa na akaunti mpya chache zaidi kwenye Wikipedia ya Kiswahili" },
    none: { en: "The number of our events in a month did not clearly match the number of new accounts", sw: "Idadi ya matukio yetu kwa mwezi haikuonyesha uhusiano wa wazi na idadi ya akaunti mpya" },
  },
  eventsKeep: {
    title: { en: "Events joined and continued editing", sw: "Matukio waliyoshiriki na kuendelea kuhariri" },
    x: "Events the person joined", y: "Months editing after first event (%)",
    pos:  { en: "People who joined more events edited in more of the following months", sw: "Watu walioshiriki matukio mengi zaidi walihariri katika miezi mingi zaidi iliyofuata" },
    neg:  { en: "People who joined more events edited in fewer of the following months", sw: "Watu walioshiriki matukio mengi zaidi walihariri katika miezi michache zaidi iliyofuata" },
    none: { en: "Joining more events did not clearly match editing in more months", sw: "Kushiriki matukio mengi hakukuonyesha uhusiano wa wazi na kuhariri miezi mingi zaidi" },
  },
  startStrong: {
    title: { en: "A strong start and staying", sw: "Kuanza kwa nguvu na kuendelea" },
    x: "Articles in the first event month", y: `Still editing ${STILL_AFTER}+ months later (1 = yes)`,
    pos:  { en: `People who edited more articles in their first event month were more likely to still be editing ${STILL_AFTER}+ months later`, sw: `Watu waliohariri makala nyingi zaidi katika mwezi wa tukio lao la kwanza walikuwa na uwezekano mkubwa zaidi wa kuendelea kuhariri baada ya miezi ${STILL_AFTER}+` },
    neg:  { en: `People who edited more articles in their first event month were less likely to still be editing ${STILL_AFTER}+ months later`, sw: `Watu waliohariri makala nyingi zaidi katika mwezi wa tukio lao la kwanza walikuwa na uwezekano mdogo zaidi wa kuendelea kuhariri baada ya miezi ${STILL_AFTER}+` },
    none: { en: `How much people edited in their first event month did not clearly match whether they were still editing ${STILL_AFTER}+ months later`, sw: `Kiasi walichohariri katika mwezi wa kwanza hakikuonyesha uhusiano wa wazi na kuendelea kuhariri baada ya miezi ${STILL_AFTER}+` },
  },
  membersOthers: {
    title: { en: "Our members' edits and everyone else's", sw: "Mahariri ya wanajamii wetu na ya wengine" },
    x: "Our members' article edits", y: "Other editors' article edits",
    pos:  { en: "In months when our members edited more, the rest of Swahili Wikipedia also edited more", sw: "Katika miezi ambayo wanajamii wetu walihariri zaidi, wahariri wengine wa Wikipedia ya Kiswahili pia walihariri zaidi" },
    neg:  { en: "In months when our members edited more, the rest of Swahili Wikipedia edited less", sw: "Katika miezi ambayo wanajamii wetu walihariri zaidi, wahariri wengine wa Wikipedia ya Kiswahili walihariri kidogo" },
    none: { en: "Our members' editing and the rest of the wiki's editing did not clearly move together", sw: "Uhariri wa wanajamii wetu na wa wiki nzima haukuonyesha uhusiano wa wazi" },
  },
};

function describe(def, r, n, unit, min) {
  const s = strengthOf(r, n, min);
  const unitEn = unit === "months" ? "months" : "people";
  const unitSw = unit === "months" ? "miezi" : "watu";
  if (s === "few") {
    return {
      en: `Too few ${unitEn} to be sure yet (${n}; at least ${min} needed).`,
      sw: `Bado hakuna data ya kutosha kuwa na uhakika (${unitSw} ${n}; angalau ${min} ${unit === "months" ? "inahitajika" : "wanahitajika"}).`,
    };
  }
  if (s === "flat") {
    return {
      en: `Can't tell yet: one of the two figures was the same every time (${n} ${unitEn}). Check that events have dates and monthly reports are saved.`,
      sw: `Bado haijulikani: moja ya takwimu hizi mbili ilikuwa sawa kila mara (${unitSw} ${n}). Hakikisha matukio yana tarehe na ripoti za kila mwezi zimehifadhiwa.`,
    };
  }
  const base = s === "none" ? def.none : r > 0 ? def.pos : def.neg;
  const rr = r === null ? "—" : r.toFixed(2);
  return {
    en: `${base.en} (${STRENGTHS[s].en.toLowerCase()}, r = ${rr}, ${n} ${unitEn}).`,
    sw: `${base.sw} (${STRENGTHS[s].sw.toLowerCase()}, r = ${rr}, ${unitSw} ${n}).`,
  };
}

function pattern(id, points, unit, skipped = []) {
  const def = TEXT[id];
  const min = unit === "months" ? MIN_MONTHS : MIN_PEOPLE;
  const r = pearson(points.map(p => p.x), points.map(p => p.y));
  const n = points.length;
  return { id, title: def.title, xLabel: def.x, yLabel: def.y, points, r, n, unit, min, strength: strengthOf(r, n, min), text: describe(def, r, n, unit, min), skipped };
}

/**
 * All patterns for the period.
 * months: [{ month, events, active, newAccounts }] (trend months in the period)
 * share:  shareByMonth() rows
 * skipUnusual: leave out months with unusual values (unusualMonths()).
 */
export function findPatterns({ months = [], share = [], people = [], activity = new Map(), lastMonth = "", skipUnusual = false } = {}) {
  const monthly = (rows, key) => {
    const odd = unusualMonths(rows, key);
    const use = skipUnusual ? rows.filter(r => !odd.includes(r.month)) : rows;
    return { use, odd };
  };
  const out = [];
  {
    const { use, odd } = monthly(months, "active");
    out.push({ ...pattern("eventsActive", use.map(m => ({ x: m.events, y: m.active, label: m.month })), "months", skipUnusual ? odd : []), unusual: odd });
  }
  {
    const { use, odd } = monthly(months, "newAccounts");
    out.push({ ...pattern("eventsAccounts", use.map(m => ({ x: m.events, y: m.newAccounts, label: m.month })), "months", skipUnusual ? odd : []), unusual: odd });
  }
  {
    const pts = [];
    for (const p of people) {
      if (!p.username || !p.attended.size) continue;
      const key = userKey(p.username);
      const after = [...activity.keys()].filter(m => m > p.firstMonth && m <= lastMonth);
      if (!after.length) continue;
      const editing = after.filter(m => editedIn(activity, key, m)).length;
      pts.push({ x: p.attended.size, y: Math.round((editing / after.length) * 100), label: p.username });
    }
    out.push({ ...pattern("eventsKeep", pts, "people"), unusual: [] });
  }
  {
    const pts = [];
    for (const p of people) {
      if (!p.username || !p.attended.size || shiftMonth(p.firstMonth, STILL_AFTER) > lastMonth) continue;
      const key = userKey(p.username);
      const first = activity.get(p.firstMonth)?.articles.get(key) || 0;
      pts.push({ x: first, y: editedFrom(activity, key, shiftMonth(p.firstMonth, STILL_AFTER), lastMonth) ? 1 : 0, label: p.username });
    }
    out.push({ ...pattern("startStrong", pts, "people"), unusual: [] });
  }
  {
    const { use, odd } = monthly(share, "otherEdits");
    out.push({ ...pattern("membersOthers", use.map(s => ({ x: s.memberEdits, y: s.otherEdits, label: s.month })), "months", skipUnusual ? odd : []), unusual: odd });
  }
  return out;
}

const WOMAN = /^(f|female|woman|women|mwanamke|ke)$/i;
const MAN = /^(m|male|man|men|mwanaume|me)$/i;

// Still editing 3+ months later — women vs men (a comparison, not a correlation).
export function genderRetention(funnel, activity, lastMonth) {
  const groups = [
    { id: "women", en: "Women", sw: "Wanawake", test: WOMAN },
    { id: "men",   en: "Men",   sw: "Wanaume",  test: MAN },
  ].map(g => {
    const list = funnel.observable.filter(p => g.test.test(String(p.gender || "").trim()));
    const still = list.filter(p => editedFrom(activity, userKey(p.username), shiftMonth(p.firstMonth, STILL_AFTER), lastMonth)).length;
    return { id: g.id, en: g.en, sw: g.sw, n: list.length, still, rate: pct(still, list.length) };
  });
  const enough = groups.every(g => g.n >= 5);
  return { groups, enough };
}

// Busiest and quietest months by active editors.
export function seasons(months) {
  if (months.length < 3) return null;
  const sorted = [...months].sort((a, b) => b.active - a.active);
  return { busiest: sorted[0], quietest: sorted[sorted.length - 1] };
}

// ── Key findings (ready to share) ─────────────────────────────────────────────
export function keyFindings({ share = [], funnel = null, patterns = [], gender = null, season = null, wikiLabel = "Swahili Wikipedia", wikiLabelSw = "Wikipedia ya Kiswahili" } = {}) {
  const out = [];
  const latest = share[share.length - 1];
  if (latest) {
    out.push({
      id: "share",
      en: `In ${monthText(latest.month)}, ${latest.activeMembers} of the ${fmt(latest.active)} active editors on ${wikiLabel} (${latest.peoplePct}%) were Kilimanjaro community members, making ${latest.editsPct}% of all article edits.`,
      sw: `Mwezi ${monthText(latest.month, "sw")}, wahariri ${latest.activeMembers} kati ya wahariri hai ${fmt(latest.active)} wa ${wikiLabelSw} (${latest.peoplePct}%) walikuwa wanajamii wa Kilimanjaro, na walifanya ${latest.editsPct}% ya mahariri yote ya makala.`,
    });
  }
  if (share.length >= 2) {
    const avgP = Math.round(share.reduce((s, r) => s + r.peoplePct, 0) / share.length);
    const avgE = Math.round(share.reduce((s, r) => s + r.editsPct, 0) / share.length);
    out.push({
      id: "shareAvg",
      en: `Over ${share.length} months (${monthText(share[0].month)} – ${monthText(latest.month)}), our members were on average ${avgP}% of ${wikiLabel}'s active editors and made ${avgE}% of its article edits.`,
      sw: `Katika miezi ${share.length} (${monthText(share[0].month, "sw")} – ${monthText(latest.month, "sw")}), wanajamii wetu walikuwa kwa wastani ${avgP}% ya wahariri hai wa ${wikiLabelSw} na walifanya ${avgE}% ya mahariri yake ya makala.`,
    });
  }
  if (funnel && funnel.steps[0].count) {
    const st = Object.fromEntries(funnel.steps.map(s => [s.id, s]));
    const stillPct = pct(st.still.count, st.still.of);
    out.push({
      id: "funnel",
      en: `${fmt(st.took.count)} people took part in our events; ${fmt(st.username.count)} have a Wikipedia username and ${fmt(st.edited.count)} edited in their event month or the next.` +
        (st.still.of ? ` Of the ${fmt(st.still.of)} whose first event was ${STILL_AFTER}+ months ago, ${fmt(st.still.count)} (${stillPct}%) are still editing.` : ""),
      sw: `Watu ${fmt(st.took.count)} walishiriki matukio yetu; ${fmt(st.username.count)} wana jina la mtumiaji la Wikipedia na ${fmt(st.edited.count)} walihariri katika mwezi wa tukio au unaofuata.` +
        (st.still.of ? ` Kati ya ${fmt(st.still.of)} ambao tukio lao la kwanza lilikuwa miezi ${STILL_AFTER}+ iliyopita, ${fmt(st.still.count)} (${stillPct}%) bado wanahariri.` : ""),
    });
  }
  for (const p of patterns) {
    if (p.strength === "strong" || p.strength === "some") out.push({ id: `pattern-${p.id}`, en: p.text.en, sw: p.text.sw });
  }
  if (gender?.enough) {
    const [w, m] = gender.groups;
    out.push({
      id: "gender",
      en: `${w.rate}% of women and ${m.rate}% of men who joined our events were still editing ${STILL_AFTER}+ months later (${w.n} women, ${m.n} men).`,
      sw: `${w.rate}% ya wanawake na ${m.rate}% ya wanaume walioshiriki matukio yetu bado walikuwa wanahariri baada ya miezi ${STILL_AFTER}+ (wanawake ${w.n}, wanaume ${m.n}).`,
    });
  }
  if (season && season.busiest.month !== season.quietest.month) {
    out.push({
      id: "season",
      en: `The busiest month was ${monthText(season.busiest.month)} with ${fmt(season.busiest.active)} active editors; the quietest was ${monthText(season.quietest.month)} with ${fmt(season.quietest.active)}.`,
      sw: `Mwezi wenye shughuli nyingi zaidi ulikuwa ${monthText(season.busiest.month, "sw")} wenye wahariri hai ${fmt(season.busiest.active)}; wenye shughuli chache zaidi ulikuwa ${monthText(season.quietest.month, "sw")} wenye ${fmt(season.quietest.active)}.`,
    });
  }
  return out;
}

// ── Definitions (one meaning everywhere) ──────────────────────────────────────
export const DEFINITIONS = [
  { term: { en: "Active editor (Wikimedia)", sw: "Mhariri hai (Wikimedia)" },
    en: "A registered person with 5 or more edits on articles in a month, as counted by Wikimedia Statistics for the whole wiki.",
    sw: "Mtu aliyejisajili aliyefanya mahariri 5 au zaidi kwenye makala ndani ya mwezi mmoja, kama yanavyohesabiwa na Takwimu za Wikimedia kwa wiki nzima." },
  { term: { en: "Very active editor", sw: "Mhariri hai sana" },
    en: "100 or more edits on articles in a month (Wikimedia Statistics).",
    sw: "Mahariri 100 au zaidi kwenye makala ndani ya mwezi mmoja (Takwimu za Wikimedia)." },
  { term: { en: "Active contributor (our measure)", sw: "Mchangiaji hai (kipimo chetu)" },
    en: "A community member who edited at least 30 different articles in a month (Wikidata 100 items, Commons 20 files). Used for recognition and certificates.",
    sw: "Mwanajamii aliyehariri angalau makala 30 tofauti ndani ya mwezi (Wikidata vipengele 100, Commons faili 20). Hutumika kwa utambuzi na vyeti." },
  { term: { en: "Still editing", sw: "Bado anahariri" },
    en: "Edited at least one article in the month.",
    sw: "Amehariri angalau makala moja ndani ya mwezi." },
  { term: { en: "Retained editor", sw: "Mhariri aliyedumu" },
    en: `Still editing in 3 or more months of the grant, or still editing ${STILL_AFTER}+ months after their first event.`,
    sw: `Bado anahariri katika miezi 3 au zaidi ya ruzuku, au bado anahariri miezi ${STILL_AFTER}+ baada ya tukio lake la kwanza.` },
  { term: { en: "New editor", sw: "Mhariri mpya" },
    en: "Said on the registration form that they had never edited Wikipedia before.",
    sw: "Alisema kwenye fomu ya usajili kwamba hajawahi kuhariri Wikipedia kabla." },
  { term: { en: "Returning participant", sw: "Mshiriki anayerudi" },
    en: "Took part in two or more of our events, or in this grant and an earlier one.",
    sw: "Alishiriki matukio yetu mawili au zaidi, au katika ruzuku hii na iliyotangulia." },
  { term: { en: "Community member", sw: "Mwanajamii" },
    en: "On our Community members list (Active contributors). All members are volunteers and receive end-of-grant certificates.",
    sw: "Yupo kwenye orodha yetu ya wanajamii (Wachangiaji hai). Wanajamii wote ni wanaojitolea na hupokea vyeti mwishoni mwa ruzuku." },
  { term: { en: "Our share", sw: "Sehemu yetu" },
    en: "Our members among the wiki's active editors, and their part of all article edits, from Wikimedia's top 100 editors list.",
    sw: "Wanajamii wetu kati ya wahariri hai wa wiki, na sehemu yao ya mahariri yote ya makala, kutoka orodha ya Wikimedia ya wahariri 100 bora." },
  { term: { en: "Correlation (r)", sw: "Uhusiano (r)" },
    en: "How closely two figures move together, from −1 to +1. 0.5 or more (either way) = strong link, 0.3–0.5 = some link. A link is not proof that one causes the other.",
    sw: "Jinsi takwimu mbili zinavyoenda pamoja, kuanzia −1 hadi +1. 0.5 au zaidi = uhusiano mkubwa, 0.3–0.5 = uhusiano kiasi. Uhusiano si uthibitisho kwamba moja husababisha nyingine." },
];

// ── One month ─────────────────────────────────────────────────────────────────

// Events held in a month: [{ title }] — dashboard events running that month +
// dated forms not linked to one (same rule as eventsByMonth()).
export function eventsInMonth({ forms = [], events = [] } = {}, month) {
  const linked = new Set(events.flatMap(e => e.formIds || []));
  const out = [];
  for (const e of events) {
    const s = (e.start || "").slice(0, 7), en = (e.end || e.start || "").slice(0, 7);
    if (s && s <= month && (en || s) >= month) out.push({ title: e.title || e.slug || "Event" });
  }
  for (const f of forms) if ((f.date || "").slice(0, 7) === month && !linked.has(f.id)) out.push({ title: f.title || "Event" });
  return out;
}

function change(now, before) {
  if (before === undefined || before === null) return null;
  return now - before;
}
function changeEn(d, label) {
  if (d === null) return "";
  return d === 0 ? `the same as ${label}` : `${fmt(Math.abs(d))} ${d > 0 ? "more" : "fewer"} than ${label}`;
}
function changeSw(d, label) {
  if (d === null) return "";
  return d === 0 ? `sawa na ${label}` : `${fmt(Math.abs(d))} ${d > 0 ? "zaidi ya" : "pungufu ya"} ${label}`;
}

/**
 * Insights for one month: facts for the screen + ready-to-share findings.
 * trend: wiki rows covering at least month-12 … month; activity: wikiActivity();
 * people: peopleJourneys() limited to that month; report: the saved whole-wiki
 * report of that month (sw.wikipedia) or null.
 */
export function monthInsights({ month, trend = [], topByMonth = new Map(), activity = new Map(), memberKeys = new Set(),
  memberName = new Map(), people = [], eventList = [], report = null, threshold = 30 } = {}) {
  const row = trend.find(r => r.month === month);
  const prevMonth = shiftMonth(month, -1), yearAgo = shiftMonth(month, -12);
  const prev = trend.find(r => r.month === prevMonth);
  const last = trend.find(r => r.month === yearAgo);
  const share = shareByMonth(trend.filter(r => r.month === month || r.month === prevMonth), topByMonth, memberKeys);
  const sNow = share.find(r => r.month === month), sPrev = share.find(r => r.month === prevMonth);
  const top = topByMonth.get(month) || [];
  const recruit = top.filter(t => t.edits >= ACTIVE_MIN_EDITS && !memberKeys.has(userKey(t.username)));
  const news = report ? monthlyNews(report.rows || []) : null;
  const editingNow = activity.get(month)?.editing || new Set();
  const editingPrev = activity.get(prevMonth)?.editing || new Set();
  const cameBack = [...editingNow].filter(k => memberKeys.has(k) && !editingPrev.has(k) && activity.has(prevMonth));
  const withUser = people.filter(p => p.username && p.attended.size);
  const editedNow = withUser.filter(p => editingNow.has(userKey(p.username)));
  const bestNames = (news?.best || []).map(r => memberName.get(userKey(r.username)) || r.name || r.username);

  const facts = {
    row, prev, last, sNow, sPrev, recruit, news, cameBack: cameBack.length, events: eventList,
    people: people.length, withUser: withUser.length, editedNow: editedNow.length, newPeople: people.filter(p => p.isNew).length,
    bestNames, reportMissing: !report,
  };

  const M = monthText(month), Msw = monthText(month, "sw");
  const P = monthText(prevMonth), Psw = monthText(prevMonth, "sw");
  const Y = monthText(yearAgo), Ysw = monthText(yearAgo, "sw");
  const findings = [];
  if (row) {
    const parts = [changeEn(change(row.active, prev?.active), P), changeEn(change(row.active, last?.active), Y)].filter(Boolean);
    const partsSw = [changeSw(change(row.active, prev?.active), Psw), changeSw(change(row.active, last?.active), Ysw)].filter(Boolean);
    findings.push({
      id: "m-wiki",
      en: `In ${M}, Swahili Wikipedia had ${fmt(row.active)} active editors${parts.length ? ` (${parts.join("; ")})` : ""}, ${fmt(row.edits)} article edits, ${fmt(row.newPages)} new articles and ${fmt(row.newAccounts)} new accounts.`,
      sw: `Mwezi ${Msw}, Wikipedia ya Kiswahili ilikuwa na wahariri hai ${fmt(row.active)}${partsSw.length ? ` (${partsSw.join("; ")})` : ""}, mahariri ${fmt(row.edits)} ya makala, makala mpya ${fmt(row.newPages)} na akaunti mpya ${fmt(row.newAccounts)}.`,
    });
  }
  if (sNow) {
    const d = sPrev ? sNow.peoplePct - sPrev.peoplePct : null;
    const dEn = d === null ? "" : d === 0 ? `, the same share as ${P}` : `, ${Math.abs(d)} percentage point${Math.abs(d) === 1 ? "" : "s"} ${d > 0 ? "up" : "down"} on ${P}`;
    const dSw = d === null ? "" : d === 0 ? `, sawa na ${Psw}` : `, ${d > 0 ? "ongezeko" : "upungufu"} la asilimia ${Math.abs(d)} ukilinganisha na ${Psw}`;
    findings.push({
      id: "m-share",
      en: `${sNow.activeMembers} of the ${fmt(sNow.active)} active editors (${sNow.peoplePct}%) were Kilimanjaro community members${dEn}. They made ${sNow.editsPct}% of all article edits.`,
      sw: `Wahariri ${sNow.activeMembers} kati ya wahariri hai ${fmt(sNow.active)} (${sNow.peoplePct}%) walikuwa wanajamii wa Kilimanjaro${dSw}. Walifanya ${sNow.editsPct}% ya mahariri yote ya makala.`,
    });
  }
  if (eventList.length || people.length) {
    const names = eventList.slice(0, 3).map(e => e.title).join("; ");
    findings.push({
      id: "m-events",
      en: `We held ${eventList.length} event${eventList.length === 1 ? "" : "s"} in ${M}${names ? ` (${names}${eventList.length > 3 ? "; …" : ""})` : ""}. ${fmt(people.length)} people took part, ${fmt(facts.newPeople)} of them new to Wikipedia; ${fmt(withUser.length)} have a username and ${fmt(editedNow.length)} edited that month.`,
      sw: `Tulifanya matukio ${eventList.length} mwezi ${Msw}${names ? ` (${names}${eventList.length > 3 ? "; …" : ""})` : ""}. Watu ${fmt(people.length)} walishiriki, kati yao ${fmt(facts.newPeople)} wapya kwenye Wikipedia; ${fmt(withUser.length)} wana jina la mtumiaji na ${fmt(editedNow.length)} walihariri mwezi huo.`,
    });
  }
  if (news) {
    const best = bestNames.length ? ` Best contributor: ${bestNames.join(" and ")} (${fmt(news.best[0].articles)} articles).` : "";
    const bestSw = bestNames.length ? ` Mchangiaji bora: ${bestNames.join(" na ")} (makala ${fmt(news.best[0].articles)}).` : "";
    findings.push({
      id: "m-members",
      en: `${fmt(news.editing)} community members edited Swahili Wikipedia in ${M}; ${fmt(news.active)} reached the active contributor level (${threshold}+ different articles). Together they improved ${fmt(news.articles)} articles and started ${fmt(news.created)} new ones.${best}`,
      sw: `Wanajamii ${fmt(news.editing)} walihariri Wikipedia ya Kiswahili mwezi ${Msw}; ${fmt(news.active)} walifikia kiwango cha mchangiaji hai (makala ${threshold}+ tofauti). Kwa pamoja waliboresha makala ${fmt(news.articles)} na kuanzisha makala mpya ${fmt(news.created)}.${bestSw}`,
    });
  }
  if (cameBack.length) {
    findings.push({
      id: "m-back",
      en: `${cameBack.length} community member${cameBack.length === 1 ? "" : "s"} edited in ${M} without having edited in ${P}.`,
      sw: `Wanajamii ${cameBack.length} walihariri mwezi ${Msw} bila kuwa wamehariri mwezi ${Psw}.`,
    });
  }
  if (recruit.length) {
    const names = recruit.slice(0, 3).map(t => t.username).join(", ");
    findings.push({
      id: "m-recruit", internal: true,
      en: recruit.length === 1
        ? `1 active editor in ${M} isn't our member yet (for example ${names}). Consider inviting them to our events.`
        : `${recruit.length} active editors in ${M} aren't our members yet (for example ${names}). Consider inviting them to our events.`,
      sw: `Wahariri hai ${recruit.length} wa mwezi ${Msw} bado si wanajamii wetu (kwa mfano ${names}). Fikiria kuwaalika kwenye matukio yetu.`,
    });
  }
  return { facts, findings };
}
