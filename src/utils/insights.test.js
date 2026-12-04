import {
  pearson, strengthOf, unusualMonths, wikiActivity, eventsByMonth, peopleJourneys, growthFunnel,
  shareByMonth, findPatterns, genderRetention, keyFindings, monthsBetween,
} from "./insights";

test("pearson and strength", () => {
  expect(pearson([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1);
  expect(pearson([1, 2, 3, 4], [8, 6, 4, 2])).toBeCloseTo(-1);
  expect(pearson([1, 1, 1], [1, 2, 3])).toBeNull();
  expect(strengthOf(0.9, 5, 10)).toBe("few");
  expect(strengthOf(0.6, 12, 10)).toBe("strong");
  expect(strengthOf(-0.35, 12, 10)).toBe("some");
  expect(strengthOf(0.1, 12, 10)).toBe("none");
});

test("unusualMonths flags a month far from the rest", () => {
  const rows = [3000, 3100, 2900, 3050, 2950, 9000].map((v, i) => ({ month: `2026-0${i + 1}`, v }));
  expect(unusualMonths(rows, "v")).toEqual(["2026-06"]);
});

test("journeys → funnel: attendance, usernames, editing after the event, still editing 3+ months later", () => {
  const forms = [{ id: "f1", date: "2026-01-20" }, { id: "f2", date: "2026-03-10" }];
  const participants = [
    { id: "1", formId: "f1", wikimediaUsername: "Amina", gender: "Female" },
    { id: "2", formId: "f2", wikimediaUsername: "amina", gender: "Female" },   // same person, 2nd event
    { id: "3", formId: "f1", wikimediaUsername: "Baraka", gender: "Male" },
    { id: "4", formId: "f1", name: "No Username", gender: "Male" },
    { id: "5", formId: "f1", wikimediaUsername: "Dora", gender: "Female" },
  ];
  const registrations = [{ formId: "f1", wikimediaUsername: "Dora", attendance: "absent" }];
  const people = peopleJourneys({ participants, registrations, forms });
  expect(people).toHaveLength(4);
  const amina = people.find(p => p.username === "Amina");
  expect(amina.firstMonth).toBe("2026-01");
  expect(amina.attended.size).toBe(2);

  const reports = [
    { wiki: "sw.wikipedia.org", month: "2026-01", rows: [{ username: "Amina", articles: 40, active: true, editing: true }, { username: "Baraka", articles: 2, editing: true }] },
    { wiki: "sw.wikipedia.org", month: "2026-04", rows: [{ username: "Amina", articles: 5, editing: true }] },
    { wiki: "sw.wikipedia.org", month: "2026-04", scope: "events", rows: [{ username: "Baraka", articles: 5, editing: true }] },   // other scope: ignored
  ];
  const top = new Map([["2026-02", [{ username: "Baraka", edits: 3 }]]]);
  const activity = wikiActivity({ reports, topByMonth: top });
  const f = growthFunnel(people, activity, "2026-05");
  expect(f.steps.map(s => s.count)).toEqual([4, 3, 2, 2, 1, 1]);   // took, attended, username, edited, still, active
  expect(f.steps[4].of).toBe(2);
  const g = genderRetention(f, activity, "2026-05");
  expect(g.groups.map(x => [x.n, x.still])).toEqual([[1, 1], [1, 0]]);
  expect(g.enough).toBe(false);
});

test("events per month don't double count a form linked to a dashboard event", () => {
  const m = eventsByMonth({
    events: [{ id: "e1", start: "2026-01-05", end: "2026-02-10", formIds: ["f1"] }],
    forms: [{ id: "f1", date: "2026-01-05" }, { id: "f2", date: "2026-01-20" }],
  });
  expect([...m]).toEqual([["2026-01", 2], ["2026-02", 1]]);
});

test("share, patterns and findings", () => {
  const months = monthsBetween("2025-01", "2025-12");
  const trend = months.map((month, i) => ({ month, active: 50 + i * 2, edits: 5000 + i * 100, newAccounts: 100 }));
  const top = new Map(months.map((month, i) => [month, [{ username: "Amina", edits: 100 + i * 10 }, { username: "Other", edits: 50 }]]));
  const share = shareByMonth(trend, top, new Set(["amina"]));
  expect(share[0]).toMatchObject({ activeMembers: 1, memberEdits: 100, otherEdits: 4900, peoplePct: 2, editsPct: 2 });
  const rows = trend.map((t, i) => ({ ...t, events: i }));   // more events, more active editors
  const patterns = findPatterns({ months: rows, share, people: [], activity: new Map(), lastMonth: "2025-12" });
  const ev = patterns.find(p => p.id === "eventsActive");
  expect(ev.strength).toBe("strong");
  expect(ev.text.en).toMatch(/^Months with more of our events had more active editors/);
  expect(patterns.find(p => p.id === "eventsAccounts").strength).toBe("flat");   // new accounts never change
  expect(patterns.find(p => p.id === "eventsKeep").strength).toBe("few");
  const findings = keyFindings({ share, patterns });
  expect(findings[0].en).toBe("In December 2025, 1 of the 72 active editors on Swahili Wikipedia (1%) were Kilimanjaro community members, making 3% of all article edits.");
  expect(findings[0].sw).toMatch(/^Mwezi Desemba 2025/);
  expect(findings.some(f => f.id === "pattern-eventsActive")).toBe(true);
});
