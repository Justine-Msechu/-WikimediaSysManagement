import { dashboardSlugFor, fetchDashboardEvent } from "./wikiImport";

const SLUG = "Wikimedia_Community_Kilimanjaro/WCK_Monthly_Edit-a-thon_Desemba_2026";
const json = (body) => ({ ok: true, status: 200, json: async () => body });
const fakeFetch = (routes) => async (url) => {
  for (const [part, body] of Object.entries(routes)) if (url.includes(part)) return json(body);
  return { ok: false, status: 404, json: async () => ({}) };
};
const routes = {
  "courses/search.json": { courses: [
    { slug: "Other/WCK_Monthly_Edit-a-thon_Desemba_2025", title: "WCK Monthly Edit-a-thon Desemba 2025" },
    { slug: SLUG, title: "WCK Monthly Edit-a-thon Desemba 2026" },
  ] },
  "course.json": { course: {
    title: "WCK Monthly Edit-a-thon Desemba 2026", start: "2026-11-26T21:00:00.000Z", end: "2026-12-31T20:59:00.000Z",
    created_count: "189", edited_count: "298", character_sum: 2407140, references_count: "3.8K", upload_count: 0,
    home_wiki: { language: "sw", project: "wikipedia" },
  } },
  "users.json": { course: { users: [
    { username: "Organiser One", role: 1, registered_at: "2015-01-01T00:00:00Z" },
    { username: "Sironga22", role: 0, registered_at: "2026-03-14T17:21:16Z" },
    { username: "Newbie", role: 0, registered_at: "2026-11-20T08:00:00Z" },      // within 30 days before start
    { username: "Newer", role: 0, registered_at: "2026-12-05T08:00:00Z" },       // during the event
    { username: "Sironga22", role: 0, registered_at: "2026-03-14T17:21:16Z" },   // listed twice
  ] } },
};

test("an Event: page link finds the dashboard course with the same name", async () => {
  const url = "https://sw.wikipedia.org/wiki/Event:Wikimedia_Community_Kilimanjaro_2026-27_Monthly_Edit-thon/WCK_Monthly_Edit-a-thon_Desemba_2026";
  expect(await dashboardSlugFor(url, { fetchImpl: fakeFetch(routes) })).toBe(SLUG);
  expect(await dashboardSlugFor(`https://outreachdashboard.wmflabs.org/courses/${SLUG}/home`)).toBe(SLUG);
  expect(await dashboardSlugFor("https://sw.wikipedia.org/wiki/Maalum:EventDetails/2936", { fetchImpl: fakeFetch(routes) })).toBe("");
});

test("event results: participants without organisers, dashboard totals, new accounts, whole event period", async () => {
  const r = await fetchDashboardEvent(SLUG, { fetchImpl: fakeFetch(routes), now: Date.parse("2026-12-01T12:00:00Z") });
  expect(r.participants.map(p => p.username)).toEqual(["Sironga22", "Newbie", "Newer"]);
  expect(r.organisers).toEqual(["Organiser One"]);
  expect(r.totals).toMatchObject({ created: 189, editedAll: 298, edited: 109, characters: 2407140, newAccounts: 2 });
  expect(r.start).toBe("2026-11-26T21:00:00.000Z");
  expect(r.running).toBe(true);
  expect(r.origin).toBe("https://sw.wikipedia.org");
});
