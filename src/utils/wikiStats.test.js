import { fetchWikiTrend, fetchTopEditors, compareWithMembers } from "./wikiStats";

const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const notFound = { ok: false, status: 404, json: async () => ({}) };
const res = (field, pairs) => ok({ items: [{ results: pairs.map(([m, v]) => ({ timestamp: `${m}-01T00:00:00.000Z`, [field]: v })) }] });

test("fetchWikiTrend combines activity levels, edits, new pages and accounts per month", async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    if (url.includes("/1..4-edits/")) return res("editors", [["2026-10", 100], ["2026-11", 90]]);
    if (url.includes("/5..24-edits/")) return res("editors", [["2026-10", 47], ["2026-11", 33]]);
    if (url.includes("/25..99-edits/")) return res("editors", [["2026-10", 20], ["2026-11", 25]]);
    if (url.includes("/100..-edits/")) return res("editors", [["2026-10", 9], ["2026-11", 11]]);
    if (url.includes("/edits/aggregate/")) return res("edits", [["2026-10", 5872], ["2026-11", 10365]]);
    if (url.includes("/edited-pages/new/")) return res("new_pages", [["2026-10", 3338]]);
    if (url.includes("/registered-users/new/")) return res("new_registered_users", [["2026-10", 119], ["2026-11", 115]]);
    return notFound;
  };
  const rows = await fetchWikiTrend("sw.wikipedia.org", "2026-10", "2026-11", { fetchImpl });
  expect(urls[0]).toContain("/sw.wikipedia.org/user/content/1..4-edits/monthly/20261001/20261201");
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({ month: "2026-10", active: 76, veryActive: 9, allEditors: 176, edits: 5872, newPages: 3338, newAccounts: 119 });
  expect(rows[1]).toMatchObject({ month: "2026-11", active: 69, newPages: 0 });
});

test("a month not published yet (404) gives no rows / no top list", async () => {
  const fetchImpl = async () => notFound;
  expect(await fetchWikiTrend("sw.wikipedia.org", "2026-12", "2026-12", { fetchImpl })).toEqual([]);
  expect(await fetchTopEditors("sw.wikipedia.org", "2026-12", { fetchImpl })).toEqual([]);
});

test("top editors are marked as members ignoring capitals; share counts only 5+ edits", async () => {
  const fetchImpl = async (url) => {
    expect(url).toContain("/editors/top-by-edits/sw.wikipedia.org/user/content/2026/10/all-days");
    return ok({ items: [{ results: [{ top: [
      { user_text: "Don_Malya", edits: 805, rank: 1 },
      { user_text: "Other Person", edits: 40, rank: 2 },
      { user_text: "amina", edits: 3, rank: 3 },
    ] }] }] });
  };
  const top = await fetchTopEditors("sw.wikipedia.org", "2026-10", { fetchImpl });
  expect(top[0].username).toBe("Don Malya");
  const cmp = compareWithMembers(top, new Set(["don malya", "amina"]), { active: 2 });
  expect(cmp.rows.map(r => r.isMember)).toEqual([true, false, true]);
  expect(cmp).toMatchObject({ activeMembers: 1, activeOthers: 1, memberEdits: 808, topEdits: 848, listCut: false });
});
