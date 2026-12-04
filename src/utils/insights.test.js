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
  expect(findings[0].en).toBe("In December 2025, 1 of the 72 people who edited Swahili Wikipedia regularly (1%) were members of our community. Our members made 3% of all article edits.");
  expect(findings[0].sw).toMatch(/^Mwezi Desemba 2025/);
  expect(findings.some(f => f.id === "pattern-eventsActive")).toBe(true);
});

test("monthInsights: plain-language findings for one month", () => {
  const { monthInsights } = require("./insights");
  const trend = [
    { month: "2025-11", active: 42, edits: 2000, newPages: 100, newAccounts: 90 },
    { month: "2026-10", active: 63, edits: 5872, newPages: 3338, newAccounts: 119 },
    { month: "2026-11", active: 59, edits: 10365, newPages: 6088, newAccounts: 115 },
  ];
  const topByMonth = new Map([
    ["2026-10", [{ username: "Amina", edits: 50 }]],
    ["2026-11", [{ username: "Amina", edits: 2000 }, { username: "Baraka", edits: 40 }, { username: "Stranger", edits: 30 }]],
  ]);
  const activity = new Map([
    ["2026-10", { editing: new Set(["amina"]), active: new Set(), articles: new Map() }],
    ["2026-11", { editing: new Set(["amina", "baraka", "stranger"]), active: new Set(), articles: new Map() }],
  ]);
  const report = { rows: [
    { username: "Amina", name: "Amina J", articles: 40, created: 5, active: true, editing: true },
    { username: "Baraka", name: "Baraka M", articles: 3, created: 0, active: false, editing: true },
    { username: "Chausiku", name: "Chausiku", articles: 0, created: 0, active: false, editing: false },
  ] };
  const prevReport = { rows: [
    { username: "Amina", articles: 10, editing: true },
    { username: "Baraka", articles: 0, editing: false },
  ] };
  const people = [{ username: "Baraka", attended: new Set(["f1"]), isNew: true }, { username: "", attended: new Set(["f1"]), isNew: true }];
  const { facts, findings } = monthInsights({
    month: "2026-11", trend, topByMonth, activity, memberKeys: new Set(["amina", "baraka", "chausiku"]), people,
    eventList: [{ title: "Edit-a-thon Novemba" }, { title: "Citation cleanup" }], report, prevReport,
  });
  const byId = Object.fromEntries(findings.map(f => [f.id, f]));
  expect(byId["m-wiki"].en).toBe("In November 2026, 59 people edited Swahili Wikipedia articles regularly (5 or more edits in the month). That is 4 fewer than in October 2026 and 17 more than in November 2025. During the month, 6,088 new articles were added and 115 people opened a new account.");
  expect(byId["m-wiki"].sw).toContain("Hii ni upungufu wa 4 ukilinganisha na Oktoba 2026, na ongezeko la 17 ukilinganisha na Novemba 2025.");
  expect(byId["m-share"].en).toBe("2 of these 59 regular editors (3%) are members of our community, up from 2% in October 2026. Our members made 20% of all article edits: about 1 in every 5 edits.");
  expect(byId["m-share"].title.en).toBe("Our community's part");
  expect(byId["m-events"].en).toBe("We ran 2 events: Edit-a-thon Novemba and Citation cleanup. 2 people took part and 2 of them had never edited Wikipedia before. 1 participant has a Wikipedia account, and 1 of them edited during the month.");
  expect(byId["m-members"].en).toContain('1 member worked on 30 or more different articles, which is our "active contributor" level. Top contributor: Amina J, with 40 articles.');
  expect(byId["m-back"].en).toBe("1 member who did not edit in October 2026 came back and edited in November 2026.");   // Baraka; Chausiku didn't edit
  expect(byId["m-recruit"].internal).toBe(true);
  expect(facts.recruit).toHaveLength(1);
});

test("came back needs both months' reports; ALL-CAPS event titles are tidied", () => {
  const { monthInsights, eventsInMonth } = require("./insights");
  const { findings } = monthInsights({ month: "2026-11", report: { rows: [{ username: "A", articles: 2, editing: true }] }, memberKeys: new Set(["a"]) });
  expect(findings.some(f => f.id === "m-back")).toBe(false);
  expect(eventsInMonth({ forms: [{ id: "f", date: "2026-11-05", title: "NOVEMBER 2026 HEALTH EDIT-A-THON" }] }, "2026-11"))
    .toEqual([{ title: "November 2026 health edit-a-thon" }]);
});
