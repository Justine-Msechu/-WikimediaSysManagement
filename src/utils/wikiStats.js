// ── Whole-wiki statistics (Wikimedia Analytics, "AQS") ─────────────────────────
// Official monthly figures for a whole project — everyone, not only our
// community members — the same numbers stats.wikimedia.org shows:
//   https://wikimedia.org/api/rest_v1/metrics/…
// Anonymous, CORS open (plain GETs only — a custom header triggers a preflight
// the API rejects), kept for all past months (nothing to save in Firestore).
// editor-type "user" = registered people (bots and IP edits left out);
// page-type "content" = articles (the project's content namespaces).
// A month is published a few days after it ends; until then the API answers 404.
//
// Wikimedia's "active editor" = 5+ edits in the month (any pages), which is
// NOT our own "active contributor" (30+ different articles, wikiContribs.js).

import { normalizeUsername, shiftMonth } from "./wikiContribs";

const BASE = "https://wikimedia.org/api/rest_v1/metrics";

// Activity levels of editors/aggregate, smallest first.
export const LEVELS = [
  { id: "1..4-edits",   label: "1–4 edits" },
  { id: "5..24-edits",  label: "5–24 edits" },
  { id: "25..99-edits", label: "25–99 edits" },
  { id: "100..-edits",  label: "100+ edits" },
];
export const ACTIVE_MIN_EDITS = 5;        // Wikimedia's "active editor"
export const VERY_ACTIVE_MIN_EDITS = 100; // Wikimedia's "very active editor"

const day = (month) => `${month.replace("-", "")}01`;

// Results → Map("YYYY-MM" → value). A 404 (month not published yet) → empty map.
async function series(fetchImpl, url, field) {
  const res = await fetchImpl(url);
  if (res.status === 404) return new Map();
  if (!res.ok) throw new Error(`Wikimedia statistics answered ${res.status}`);
  const data = await res.json();
  const out = new Map();
  for (const r of data?.items?.[0]?.results || []) out.set(String(r.timestamp).slice(0, 7), Number(r[field]) || 0);
  return out;
}

/**
 * Monthly figures for `wiki` (host, e.g. "sw.wikipedia.org") from `startMonth`
 * to `endMonth` (inclusive, "YYYY-MM"). Returns one row per published month,
 * oldest first: { month, levels: {id: editors}, active, veryActive, allEditors,
 * edits, newPages, newAccounts }. Months not published yet are left out.
 */
export async function fetchWikiTrend(wiki, startMonth, endMonth, { fetchImpl = fetch } = {}) {
  const range = `monthly/${day(startMonth)}/${day(shiftMonth(endMonth, 1))}`;
  const [levelMaps, edits, newPages, newAccounts] = await Promise.all([
    Promise.all(LEVELS.map(l => series(fetchImpl, `${BASE}/editors/aggregate/${wiki}/user/content/${l.id}/${range}`, "editors"))),
    series(fetchImpl, `${BASE}/edits/aggregate/${wiki}/user/content/${range}`, "edits"),
    series(fetchImpl, `${BASE}/edited-pages/new/${wiki}/user/content/${range}`, "new_pages"),
    series(fetchImpl, `${BASE}/registered-users/new/${wiki}/${range}`, "new_registered_users"),
  ]);
  const months = new Set(levelMaps.flatMap(m => [...m.keys()]));
  return [...months].sort().map(month => {
    const levels = Object.fromEntries(LEVELS.map((l, i) => [l.id, levelMaps[i].get(month) || 0]));
    const active = levels["5..24-edits"] + levels["25..99-edits"] + levels["100..-edits"];
    return {
      month, levels, active,
      veryActive: levels["100..-edits"],
      allEditors: active + levels["1..4-edits"],
      edits: edits.get(month) || 0,
      newPages: newPages.get(month) || 0,
      newAccounts: newAccounts.get(month) || 0,
    };
  });
}

/**
 * The month's top 100 editors by article edits: [{ username, edits, rank }].
 * Empty when the month isn't published yet.
 */
export async function fetchTopEditors(wiki, month, { fetchImpl = fetch } = {}) {
  const [y, m] = month.split("-");
  const res = await fetchImpl(`${BASE}/editors/top-by-edits/${wiki}/user/content/${y}/${m}/all-days`);
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Wikimedia statistics answered ${res.status}`);
  const data = await res.json();
  return (data?.items?.[0]?.results?.[0]?.top || [])
    .map(t => ({ username: normalizeUsername(t.user_text), edits: Number(t.edits) || 0, rank: Number(t.rank) || 0 }))
    .filter(t => t.username);
}

/**
 * Our members within the month's top editors.
 * `memberKeys` = Set of userKey() (lower-case usernames).
 * Returns { rows (top + isMember), activeMembers, activeOthers, memberEdits,
 * topEdits, listCut } — listCut = the list stops at 100 while more people
 * were active, so the member count may be low.
 */
export function compareWithMembers(top, memberKeys, trendRow) {
  const rows = top.map(t => ({ ...t, isMember: memberKeys.has(t.username.toLowerCase()) }));
  const active = rows.filter(r => r.edits >= ACTIVE_MIN_EDITS);
  const activeMembers = active.filter(r => r.isMember).length;
  return {
    rows,
    activeMembers,
    activeOthers: active.length - activeMembers,
    memberEdits: rows.filter(r => r.isMember).reduce((s, r) => s + r.edits, 0),
    topEdits: rows.reduce((s, r) => s + r.edits, 0),
    listCut: !!trendRow && rows.length >= 100 && trendRow.active > active.length,
  };
}
