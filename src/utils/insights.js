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
  const plainEn = { strong: "a strong link", some: "some link" }[s];
  const plainSw = { strong: "uhusiano mkubwa", some: "uhusiano kiasi" }[s];
  return {
    en: `${base.en} (${STRENGTHS[s].en.toLowerCase()}, r = ${rr}, ${n} ${unitEn}).`,
    sw: `${base.sw} (${STRENGTHS[s].sw.toLowerCase()}, r = ${rr}, ${unitSw} ${n}).`,
    // For readers who aren't data people: no r, no jargon.
    plain: plainEn ? {
      en: `${base.en}, based on ${n} ${unitEn}. This shows ${plainEn}, but it doesn't prove that one causes the other.`,
      sw: `${base.sw}, kwa kuzingatia ${unitSw} ${n}. Hii inaonyesha ${plainSw}, lakini haithibitishi kwamba moja husababisha nyingine.`,
    } : null,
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
export function keyFindings({ share = [], funnel = null, patterns = [], gender = null, season = null } = {}) {
  const out = [];
  const latest = share[share.length - 1];
  if (latest) {
    out.push({
      id: "share", title: { en: "Our community's part", sw: "Mchango wa jamii yetu" },
      en: `In ${monthText(latest.month)}, ${latest.activeMembers} of the ${fmt(latest.active)} people who edited Swahili Wikipedia regularly (${latest.peoplePct}%) were members of our community. Our members made ${latest.editsPct}% of all article edits.`,
      sw: `Mwezi ${monthText(latest.month, "sw")}, watu ${latest.activeMembers} kati ya ${fmt(latest.active)} waliohariri Wikipedia ya Kiswahili mara kwa mara (${latest.peoplePct}%) walikuwa wanajamii wetu. Wanajamii wetu walifanya ${latest.editsPct}% ya mahariri yote ya makala.`,
    });
  }
  if (share.length >= 2) {
    const avgP = Math.round(share.reduce((s2, r) => s2 + r.peoplePct, 0) / share.length);
    const avgE = Math.round(share.reduce((s2, r) => s2 + r.editsPct, 0) / share.length);
    out.push({
      id: "shareAvg", title: { en: "Over the whole period", sw: "Katika kipindi chote" },
      en: `Over the ${share.length} months from ${monthText(share[0].month)} to ${monthText(latest.month)}, our members were on average ${avgP}% of Swahili Wikipedia's regular editors and made ${avgE}% of its article edits.`,
      sw: `Katika miezi ${share.length} kuanzia ${monthText(share[0].month, "sw")} hadi ${monthText(latest.month, "sw")}, wanajamii wetu walikuwa kwa wastani ${avgP}% ya wahariri wa kawaida wa Wikipedia ya Kiswahili na walifanya ${avgE}% ya mahariri yake ya makala.`,
    });
  }
  if (funnel && funnel.steps[0].count) {
    const st = Object.fromEntries(funnel.steps.map(x => [x.id, x]));
    const stillPct = pct(st.still.count, st.still.of);
    out.push({
      id: "funnel", title: { en: "From our events to Wikipedia", sw: "Kutoka matukio yetu hadi Wikipedia" },
      en: `${fmt(st.took.count)} people took part in our events. ${fmt(st.username.count)} of them have a Wikipedia account, and ${fmt(st.edited.count)} edited in the month of their event or the month after.` +
        (st.still.of ? ` Of the ${fmt(st.still.of)} people whose first event was at least ${STILL_AFTER} months ago, ${fmt(st.still.count)} (${stillPct}%) are still editing.` : ""),
      sw: `Watu ${fmt(st.took.count)} walishiriki matukio yetu. ${fmt(st.username.count)} kati yao wana akaunti ya Wikipedia, na ${fmt(st.edited.count)} walihariri katika mwezi wa tukio lao au mwezi uliofuata.` +
        (st.still.of ? ` Kati ya watu ${fmt(st.still.of)} ambao tukio lao la kwanza lilikuwa angalau miezi ${STILL_AFTER} iliyopita, ${fmt(st.still.count)} (${stillPct}%) bado wanahariri.` : ""),
    });
  }
  for (const p of patterns) {
    if ((p.strength === "strong" || p.strength === "some") && p.text.plain) out.push({ id: `pattern-${p.id}`, title: p.title, en: p.text.plain.en, sw: p.text.plain.sw });
  }
  if (gender?.enough) {
    const [w, m] = gender.groups;
    out.push({
      id: "gender", title: { en: "Women and men", sw: "Wanawake na wanaume" },
      en: `Among people whose first event was at least ${STILL_AFTER} months ago, ${w.rate}% of women and ${m.rate}% of men are still editing (${w.n} women, ${m.n} men).`,
      sw: `Kati ya watu ambao tukio lao la kwanza lilikuwa angalau miezi ${STILL_AFTER} iliyopita, ${w.rate}% ya wanawake na ${m.rate}% ya wanaume bado wanahariri (wanawake ${w.n}, wanaume ${m.n}).`,
    });
  }
  if (season && season.busiest.month !== season.quietest.month) {
    out.push({
      id: "season", title: { en: "Busy and quiet months", sw: "Miezi yenye shughuli nyingi na chache" },
      en: `Swahili Wikipedia was busiest in ${monthText(season.busiest.month)} (${fmt(season.busiest.active)} regular editors) and quietest in ${monthText(season.quietest.month)} (${fmt(season.quietest.active)}).`,
      sw: `Wikipedia ya Kiswahili ilikuwa na shughuli nyingi zaidi mwezi ${monthText(season.busiest.month, "sw")} (wahariri wa kawaida ${fmt(season.busiest.active)}) na chache zaidi mwezi ${monthText(season.quietest.month, "sw")} (${fmt(season.quietest.active)}).`,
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
// "NOVEMBER 2026 HEALTH EDIT-A-THON" → "November 2026 health edit-a-thon".
export function tidyTitle(t) {
  const s = String(t || "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
  if (!s || /[a-z]/.test(s)) return s;
  const low = s.toLowerCase();
  return low.charAt(0).toUpperCase() + low.slice(1);
}

export function eventsInMonth({ forms = [], events = [] } = {}, month) {
  const linked = new Set(events.flatMap(e => e.formIds || []));
  const out = [];
  for (const e of events) {
    const s = (e.start || "").slice(0, 7), en = (e.end || e.start || "").slice(0, 7);
    if (s && s <= month && (en || s) >= month) out.push({ title: tidyTitle(e.title || e.slug) || "Event" });
  }
  for (const f of forms) if ((f.date || "").slice(0, 7) === month && !linked.has(f.id)) out.push({ title: tidyTitle(f.title) || "Event" });
  return out;
}

function change(now, before) {
  if (before === undefined || before === null) return null;
  return now - before;
}
function changeEn(d, label) {
  if (d === null) return "";
  return d === 0 ? `the same as in ${label}` : `${fmt(Math.abs(d))} ${d > 0 ? "more" : "fewer"} than in ${label}`;
}
function changeSw(d, label) {
  if (d === null) return "";
  return d === 0 ? `sawa na ${label}` : `${d > 0 ? "ongezeko la" : "upungufu wa"} ${fmt(Math.abs(d))} ukilinganisha na ${label}`;
}
// 22% → "about 1 in every 5"
function oneIn(p, lang) {
  if (p < 5 || p > 60) return "";
  const n = Math.round(100 / p);
  return lang === "sw" ? `takriban hariri 1 kati ya kila ${n}` : `about 1 in every ${n} edits`;
}
const listText = (items, lang) => {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join("; ")}${lang === "sw" ? " na " : " and "}${items[items.length - 1]}`;
};

/**
 * Insights for one month: facts for the screen + ready-to-share findings in
 * plain words (EN/SW, each with a short title).
 * trend: wiki rows covering at least month-12 … month; activity: wikiActivity();
 * people: peopleJourneys() limited to that month; report / prevReport: saved
 * whole-wiki reports (sw.wikipedia) of the month and the month before, or null.
 */
export function monthInsights({ month, trend = [], topByMonth = new Map(), activity = new Map(), memberKeys = new Set(),
  memberName = new Map(), people = [], eventList = [], report = null, prevReport = null, threshold = 30 } = {}) {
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
  // Came back = editing this month, not editing last month — only when BOTH
  // months have a saved report (top lists alone miss quiet members).
  const editingRows = (r) => new Set((r?.rows || []).filter(isEditing).map(x => userKey(x.username)));
  const cameBack = report && prevReport
    ? [...editingRows(report)].filter(k => !editingRows(prevReport).has(k) && (prevReport.rows || []).some(x => userKey(x.username) === k))
    : [];
  const withUser = people.filter(p => p.username && p.attended.size);
  const editedNow = withUser.filter(p => editingNow.has(userKey(p.username)));
  const bestNames = (news?.best || []).map(r => memberName.get(userKey(r.username)) || r.name || r.username);

  const facts = {
    row, prev, last, sNow, sPrev, recruit, news, cameBack: cameBack.length, events: eventList,
    people: people.length, withUser: withUser.length, editedNow: editedNow.length, newPeople: people.filter(p => p.isNew).length,
    bestNames, reportMissing: !report, prevReportMissing: !prevReport,
  };

  const M = monthText(month), Msw = monthText(month, "sw");
  const P = monthText(prevMonth), Psw = monthText(prevMonth, "sw");
  const Y = monthText(yearAgo), Ysw = monthText(yearAgo, "sw");
  const findings = [];
  if (row) {
    const parts = [changeEn(change(row.active, prev?.active), P), changeEn(change(row.active, last?.active), Y)].filter(Boolean);
    const partsSw = [changeSw(change(row.active, prev?.active), Psw), changeSw(change(row.active, last?.active), Ysw)].filter(Boolean);
    findings.push({
      id: "m-wiki", title: { en: "Swahili Wikipedia as a whole", sw: "Wikipedia ya Kiswahili kwa ujumla" },
      en: `In ${M}, ${fmt(row.active)} people edited Swahili Wikipedia articles regularly (5 or more edits in the month).` +
        (parts.length ? ` That is ${parts.join(" and ")}.` : "") +
        ` During the month, ${fmt(row.newPages)} new articles were added and ${fmt(row.newAccounts)} people opened a new account.`,
      sw: `Mwezi ${Msw}, watu ${fmt(row.active)} walihariri makala za Wikipedia ya Kiswahili mara kwa mara (mahariri 5 au zaidi ndani ya mwezi).` +
        (partsSw.length ? ` Hii ni ${partsSw.join(", na ")}.` : "") +
        ` Katika mwezi huu, makala mpya ${fmt(row.newPages)} ziliongezwa na watu ${fmt(row.newAccounts)} walifungua akaunti mpya.`,
    });
  }
  if (sNow) {
    const fromEn = !sPrev ? "" : sPrev.peoplePct === sNow.peoplePct ? `, the same as in ${P}` : `, ${sNow.peoplePct > sPrev.peoplePct ? "up" : "down"} from ${sPrev.peoplePct}% in ${P}`;
    const fromSw = !sPrev ? "" : sPrev.peoplePct === sNow.peoplePct ? `, sawa na ${Psw}` : `, ${sNow.peoplePct > sPrev.peoplePct ? "kupanda kutoka" : "kushuka kutoka"} ${sPrev.peoplePct}% mwezi ${Psw}`;
    const ratioEn = oneIn(sNow.editsPct, "en"), ratioSw = oneIn(sNow.editsPct, "sw");
    findings.push({
      id: "m-share", title: { en: "Our community's part", sw: "Mchango wa jamii yetu" },
      en: `${sNow.activeMembers} of these ${fmt(sNow.active)} regular editors (${sNow.peoplePct}%) are members of our community${fromEn}. Our members made ${sNow.editsPct}% of all article edits${ratioEn ? `: ${ratioEn}` : ""}.`,
      sw: `Wahariri ${sNow.activeMembers} kati ya hao ${fmt(sNow.active)} (${sNow.peoplePct}%) ni wanajamii wetu${fromSw}. Wanajamii wetu walifanya ${sNow.editsPct}% ya mahariri yote ya makala${ratioSw ? `, yaani ${ratioSw}` : ""}.`,
    });
  }
  if (eventList.length || people.length) {
    const titles = eventList.map(e => e.title);
    const evEn = eventList.length ? `We ran ${eventList.length} event${eventList.length === 1 ? "" : "s"}: ${listText(titles, "en")}. ` : "";
    const evSw = eventList.length ? `Tuliendesha matukio ${eventList.length}: ${listText(titles, "sw")}. ` : "";
    findings.push({
      id: "m-events", title: { en: "Our events", sw: "Matukio yetu" },
      en: `${evEn}${fmt(people.length)} people took part` + (facts.newPeople ? ` and ${fmt(facts.newPeople)} of them had never edited Wikipedia before.` : ".") +
        (withUser.length ? ` ${fmt(withUser.length)} ${withUser.length === 1 ? "participant has" : "participants have"} a Wikipedia account, and ${fmt(editedNow.length)} of them edited during the month.` : ""),
      sw: `${evSw}Watu ${fmt(people.length)} walishiriki` + (facts.newPeople ? `, na ${fmt(facts.newPeople)} kati yao walikuwa hawajawahi kuhariri Wikipedia kabla.` : ".") +
        (withUser.length ? ` Washiriki ${fmt(withUser.length)} wana akaunti ya Wikipedia, na ${fmt(editedNow.length)} kati yao walihariri katika mwezi huu.` : ""),
    });
  }
  if (news) {
    const top1 = news.best[0];
    findings.push({
      id: "m-members", title: { en: "What our members did", sw: "Kazi ya wanajamii wetu" },
      en: `${fmt(news.editing)} of our members edited Swahili Wikipedia this month. Together they worked on ${fmt(news.articles)} different articles and started ${fmt(news.created)} new ones. ` +
        `${fmt(news.active)} member${news.active === 1 ? "" : "s"} worked on ${threshold} or more different articles, which is our "active contributor" level.` +
        (bestNames.length ? ` Top contributor: ${listText(bestNames, "en")}, with ${fmt(top1.articles)} articles.` : ""),
      sw: `Wanajamii wetu ${fmt(news.editing)} walihariri Wikipedia ya Kiswahili mwezi huu. Kwa pamoja walifanyia kazi makala ${fmt(news.articles)} tofauti na kuanzisha makala mpya ${fmt(news.created)}. ` +
        `Wanajamii ${fmt(news.active)} walifanyia kazi makala ${threshold} au zaidi tofauti, ambacho ni kiwango chetu cha "mchangiaji hai".` +
        (bestNames.length ? ` Mchangiaji bora: ${listText(bestNames, "sw")}, mwenye makala ${fmt(top1.articles)}.` : ""),
    });
  }
  if (cameBack.length) {
    findings.push({
      id: "m-back", title: { en: "Members coming back", sw: "Wanajamii waliorudi" },
      en: `${cameBack.length} member${cameBack.length === 1 ? "" : "s"} who did not edit in ${P} came back and edited in ${M}.`,
      sw: `Wanajamii ${cameBack.length} ambao hawakuhariri mwezi ${Psw} walirudi na kuhariri mwezi ${Msw}.`,
    });
  }
  if (recruit.length) {
    const names = recruit.slice(0, 3).map(t => t.username).join(", ");
    findings.push({
      id: "m-recruit", internal: true, title: { en: "People to invite", sw: "Watu wa kuwaalika" },
      en: `${recruit.length} ${recruit.length === 1 ? "person who edits" : "people who edit"} Swahili Wikipedia regularly ${recruit.length === 1 ? "is" : "are"} not yet in our community, for example ${names}. We could invite them to our events.`,
      sw: `Watu ${recruit.length} wanaohariri Wikipedia ya Kiswahili mara kwa mara bado si wanajamii wetu, kwa mfano ${names}. Tunaweza kuwaalika kwenye matukio yetu.`,
    });
  }
  return { facts, findings };
}
