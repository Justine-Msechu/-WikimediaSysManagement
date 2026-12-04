import { insightsReportHtml, monthHighlights } from "./insightsPrint";

test("printed report: escaped text, titles, no team-only findings, only the words used", () => {
  const html = insightsReportHtml({
    lang: "en", periodText: "November 2026",
    highlights: [{ big: "29%", text: "of the people who edit Swahili Wikipedia regularly are from our community (17 of 59)" }],
    findings: [
      { id: "m-events", title: { en: "Our events", sw: "Matukio yetu" }, en: "We ran 1 event: <b>Edit</b>. 25 of them had never edited Wikipedia before." },
      { id: "m-recruit", internal: true, title: { en: "People to invite" }, en: "Secret names" },
    ],
    org: { orgName: "Wikimedia Community Kilimanjaro" },
  });
  expect(html).toContain("Community report");
  expect(html).toContain("<h3>Our events</h3>");
  expect(html).toContain("&lt;b&gt;Edit&lt;/b&gt;");
  expect(html).not.toContain("Secret names");
  expect(html).toContain("Regular editor");
  expect(html).toContain("New to Wikipedia");
  expect(html).not.toContain("<dt>Link</dt>");
});

test("month highlights in plain words", () => {
  const h = monthHighlights({
    sNow: { peoplePct: 29, activeMembers: 17, active: 59, editsPct: 22 }, people: 47, newPeople: 25, events: [{}, {}, {}, {}],
    news: { articles: 628, created: 479, active: 7 }, row: { active: 59 }, prev: { active: 63 },
  }, "2026-11", "en");
  expect(h.map(x => x.big)).toEqual(["29%", "22%", "47", "628", "7", "59"]);
  expect(h[5].text).toBe("people edited Swahili Wikipedia regularly (4 fewer than October 2026)");
  expect(monthHighlights({ sNow: { peoplePct: 29, activeMembers: 17, active: 59, editsPct: 22 }, events: [] }, "2026-11", "sw")[0].text)
    .toBe("ya watu wanaohariri Wikipedia ya Kiswahili mara kwa mara ni wanajamii wetu (17 kati ya 59)");
});
