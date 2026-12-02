import React, { useState, useEffect } from "react";
import { listenMetrics, listenMetricsByGrant, updateMetrics, updateMetricsByGrant, DEFAULT_METRICS } from "../services/metricsService";
import { addAudit, AUDIT_ACTIONS } from "../services/auditService";
import { listenParticipants } from "../services/participantService";
import { listenSettings } from "../services/settingsService";
import { listenActivities } from "../services/activityService";
import { listenPrograms } from "../services/programService";
import { listenContributorReports, listenCommunityMembers, listenContributorEvents } from "../services/contributorService";
import { listenForms, getAllRegistrations } from "../services/registrationService";
import { SCOPES, reportScope, normalizeUsername, isEditing } from "../utils/wikiContribs";
import { peopleCounts } from "../utils/participantPeople";
import { participantsForGrant, grantMonthRange, reportForMembers, grantParticipation, returningPeople } from "../utils/grantScope";
import { rankingMonth, activeSummary, activeAtLeastOnce } from "../utils/eventSelection";

function fmt(n) { return (n || 0).toLocaleString(); }
function pct(r, t) { if (!t) return 0; return Math.min(999, Math.round((r / t) * 100)); }
function esc(s) { return String(s || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }

const METRIC_ROWS = [
  { key: "participants",    label: "All participants" },
  { key: "allEditors",      label: "All editors" },
  { key: "newEditors",      label: "New editors" },
  { key: "retainedEditors", label: "Retained editors" },
  { key: "allOrganizers",   label: "All organizers" },
  { key: "newOrganizers",   label: "New organizers" },
  { key: "activeContributors", label: "Active contributors (monthly)" },
];

const PROJECT_FIELDS = ["Wikipedia", "Wikimedia Commons", "Wikidata", "Wiktionary", "Wikisource"];

const SOURCE_LABEL = {
  registry:  "Participants list",
  reports:   "Monthly reports",
  rollup:    "Activity rollup",
  od:        "Outreach Dashboard",
  wikimedia: "Wikimedia API",
  manual:    "Typed by hand",
};

// "from Participants list · 2 Dec" under a result.
function SourceNote({ m }) {
  if (!m?.source) return null;
  const when = m.sourceAt ? new Date(`${m.sourceAt}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "";
  return <div style={{ fontSize: 10, color: "#999", marginTop: 3 }}>from {SOURCE_LABEL[m.source] || m.source}{when ? ` · ${when}` : ""}</div>;
}

export default function Metrics({ profile, grantId, currentGrant, firstGrantId = "", grants = [] }) {
  const [metrics,      setMetrics]      = useState(DEFAULT_METRICS);
  const [participants, setParticipants] = useState([]);
  const [activities,   setActivities]   = useState([]);
  const [programs,     setPrograms]     = useState([]);
  const [settings,     setSettings]     = useState(null);
  const [contribReports, setContribReports] = useState([]);
  const [contribScope, setContribScope] = useState("");
  const [community,    setCommunity]    = useState([]);
  const [forms,        setForms]        = useState([]);
  const [events,       setEvents]       = useState([]);
  const [registrations, setRegistrations] = useState([]);   // "" = pick automatically
  const [wikiStats,    setWikiStats]    = useState({});
  const [fetchingAll,  setFetchingAll]  = useState(false);
  const [fetchingOD,   setFetchingOD]   = useState(false);
  const [suggestion,   setSuggestion]   = useState(null);
  const [saved,        setSaved]        = useState(false);
  const canEdit = ["admin", "coordinator"].includes(profile?.role);

  useEffect(() => {
    const u1 = grantId
      ? listenMetricsByGrant(grantId, setMetrics)
      : listenMetrics(setMetrics);
    const u2 = listenParticipants(setParticipants);
    const u3 = listenSettings(setSettings);
    const u4 = listenActivities(setActivities);
    const u5 = listenPrograms(setPrograms);
    const u6 = listenContributorReports(setContribReports);
    const u7 = listenCommunityMembers(setCommunity);
    const u8 = listenForms(setForms);
    const u9 = listenContributorEvents(setEvents);
    getAllRegistrations().then(setRegistrations).catch(() => {});
    return () => { u1(); u2(); u3(); u4(); u5(); u6(); u7(); u8(); u9(); };
  }, [grantId]);

  const save = async (patch) => {
    const merged = { ...metrics, ...patch };
    if (grantId) {
      await updateMetricsByGrant(grantId, patch);
    } else {
      await updateMetrics(patch);
    }
    setMetrics(merged);
    setSaved(true); setTimeout(() => setSaved(false), 1500);
  };

  // Each result remembers where it came from (shown under the number), so the
  // apply buttons below each fill only their own figures and never undo another's.
  const stamp = (source) => ({ source, sourceAt: new Date().toISOString().slice(0, 10) });
  const result = (key, value, source) => ({ target: 0, ...(metrics[key] || {}), result: value, ...stamp(source) });

  const setIndicator = (key, field, val) => {
    const v = Number(val) || 0;
    const cur = metrics[key] || {};
    if ((Number(cur[field]) || 0) === v) return;          // nothing changed — keep its source
    save({ [key]: { ...cur, [field]: v, ...(field === "result" ? stamp("manual") : {}) } });
  };

  const setProject = (name, field, val) => {
    const projects = (metrics.projects || PROJECT_FIELDS.map(p => ({ name: p, tCreated: 0, tImproved: 0, rCreated: 0, rImproved: 0 })))
      .map(p => p.name === name ? { ...p, [field]: Number(val) || 0, ...(field.startsWith("r") ? stamp("manual") : {}) } : p);
    const before = (metrics.projects || []).find(p => p.name === name);
    if (before && (Number(before[field]) || 0) === (Number(val) || 0)) return;
    save({ projects });
  };

  const projects = metrics.projects || PROJECT_FIELDS.map(p => ({ name: p, tCreated: 0, tImproved: 0, rCreated: 0, rImproved: 0 }));

  // Scope to current grant
  const grantActivities  = grantId ? activities.filter(a => a.grantId === grantId) : activities;
  const grantParticipants = participantsForGrant(participants, programs, grantId, { forms, firstGrantId });

  // Editors are counted as people: records with the same Wikipedia username
  // (however it was typed) are one person — utils/participantPeople.js.
  const people = peopleCounts(grantParticipants);
  const registryCounts = {
    participants:    grantParticipants.length,
    allEditors:      people.editors,
    newEditors:      people.newEditors,
    retainedEditors: people.retained,
    people:          people.people,
    returning:       people.returning,
  };

  const sum = (field) => grantActivities.reduce((acc, a) => acc + (Number(a[field]) || 0), 0);

  const activityRollup = grantActivities.length === 0 ? null : {
    participants:      sum("participants"),
    newEditors:        sum("newEditors"),
    retainedEditors:   sum("retainedEditors"),
    allEditors:        sum("newEditors") + sum("retainedEditors"),
    organizers:        sum("organizers"),
    newOrganizers:     sum("newOrganizers"),
    createdSwahili:    sum("created"),
    improvedSwahili:   sum("improved"),
    createdEnglish:    sum("createdEnglish"),
    improvedEnglish:   sum("improvedEnglish"),
    commons:           sum("commons"),
    wikidata:          sum("wikidata"),
  };

  const applyActivityRollup = async () => {
    if (!activityRollup) return;
    const updatedProjects = (metrics.projects || []).map(p => {
      const name = p.name.toLowerCase();
      if (name.includes("wikipedia") && name.includes("swahili"))
        return { ...p, rCreated: activityRollup.createdSwahili, rImproved: activityRollup.improvedSwahili, ...stamp("rollup") };
      if (name.includes("wikipedia") && name.includes("english"))
        return { ...p, rCreated: activityRollup.createdEnglish, rImproved: activityRollup.improvedEnglish, ...stamp("rollup") };
      if (name.includes("commons"))
        return { ...p, rCreated: activityRollup.commons, ...stamp("rollup") };
      if (name.includes("wikidata"))
        return { ...p, rCreated: activityRollup.wikidata, ...stamp("rollup") };
      return p;
    });
    // People (participants, editors) come from the Participants list — activity
    // sums count a person once per event, so they aren't applied from here.
    await save({
      allOrganizers: result("allOrganizers", activityRollup.organizers, "rollup"),
      newOrganizers: result("newOrganizers", activityRollup.newOrganizers, "rollup"),
      projects: updatedProjects,
    });
  };

  // Active contributors — from saved monthly reports (Active contributors page)
  // "Kilimanjaro events only" when such reports exist (our own programs' result), else whole wiki.
  const hasEventReports = contribReports.some(r => reportScope(r) === "events");
  const scope = contribScope || (hasEventReports ? "events" : "all");
  // Only months inside this grant's dates (a new grant has none yet).
  const grantMonths = grantMonthRange(currentGrant);
  // ...and only this grant's community members (saved reports list everyone).
  // Grant members = community members who took part in this grant's activities.
  const participation = grantParticipation({ grants, participants, programs, forms, registrations, events, firstGrantId, members: community });
  const tookPart = participation.get(grantId) || new Set();
  const grantMembers = community.filter(m => tookPart.has(normalizeUsername(m.wikimediaUsername)));
  const grantMemberSet = new Set(grantMembers.map(m => normalizeUsername(m.wikimediaUsername)).filter(Boolean));
  const scopedReports = contribReports.filter(r => reportScope(r) === scope
    && (!currentGrant || (grantMonths && r.month >= grantMonths.start && r.month <= grantMonths.end)))
    .map(r => (currentGrant ? reportForMembers(r, grantMemberSet, isEditing) : r));
  // Retention: members who were also in an earlier grant, and those of them still editing this grant.
  const returningSet = returningPeople(participation, grants, grantId);
  const returningMembers = [...grantMemberSet].filter(u => returningSet.has(u));
  const editedThisGrant = new Set(scopedReports.filter(r => !r.partial).flatMap(r => (r.rows || []).filter(isEditing).map(x => x.username)));
  const returningEditing = returningMembers.filter(u => editedThisGrant.has(u)).length;
  const latestContribMonth = rankingMonth(scopedReports);
  const latestContrib = latestContribMonth ? activeSummary(scopedReports, latestContribMonth) : null;
  const contribOnce   = activeAtLeastOnce(scopedReports);
  const applyActiveContributors = async (value) => {
    await save({ activeContributors: result("activeContributors", value, "reports") });
  };
  const applyRetainedFromReports = async (value) => {
    await save({ retainedEditors: result("retainedEditors", value, "reports") });
  };

  // Retained editors chosen from the monthly reports are kept (not replaced by
  // the registry's "edited before" count) until changed there or by hand.
  const retainedFromReports = metrics.retainedEditors?.source === "reports";
  const applyRegistryCounts = async () => {
    await save({
      participants: result("participants", registryCounts.participants, "registry"),
      allEditors:   result("allEditors",   registryCounts.allEditors,   "registry"),
      newEditors:   result("newEditors",   registryCounts.newEditors,   "registry"),
      ...(retainedFromReports ? {} : { retainedEditors: result("retainedEditors", registryCounts.retainedEditors, "registry") }),
    });
  };

  const fetchAndSuggest = async () => {
    const withUsername = grantParticipants.filter(p => p.wikimediaUsername);
    if (!withUsername.length) {
      alert("No participants have a Wikipedia username. Add participants with usernames first.");
      return;
    }
    setFetchingAll(true);
    const stats = {};
    const BATCH = 50;
    try {
      for (let i = 0; i < withUsername.length; i += BATCH) {
        const batch = withUsername.slice(i, i + BATCH);
        const names = batch.map(p => p.wikimediaUsername).join("|");
        const url = `https://en.wikipedia.org/w/api.php?action=query&list=users&ususers=${encodeURIComponent(names)}&usprop=editcount&format=json&origin=*`;
        const res  = await fetch(url);
        const json = await res.json();
        (json?.query?.users || []).forEach(u => {
          if (!u.missing && u.editcount != null) stats[u.name] = u.editcount;
        });
      }
    } catch (err) {
      alert("Wikimedia API error: " + (err.message || "Could not fetch data."));
      setFetchingAll(false);
      return;
    }
    setWikiStats(stats);

    const activeEditors   = Object.values(stats).filter(v => v > 0).length;
    const allEditors      = Object.keys(stats).length;
    const newEditorCount  = grantParticipants.filter(p => p.isNew && p.wikimediaUsername && stats[p.wikimediaUsername] != null).length;
    const totalParticipants = grantParticipants.length;

    setSuggestion({
      participants: totalParticipants,
      allEditors,
      newEditors: newEditorCount,
      activeEditors,
      fetchedCount: allEditors,
      totalUsernames: withUsername.length,
    });
    setFetchingAll(false);
  };

  const applySuggestion = async () => {
    if (!suggestion) return;
    const patch = {};
    if (suggestion.participants > 0) patch.participants = result("participants", suggestion.participants, "wikimedia");
    if (suggestion.allEditors > 0)   patch.allEditors   = result("allEditors",   suggestion.allEditors,   "wikimedia");
    if (suggestion.newEditors > 0)   patch.newEditors   = result("newEditors",   suggestion.newEditors,   "wikimedia");
    await save(patch);
    setSuggestion(null);
  };

  const fetchFromOD = async () => {
    // This grant's own campaign only — never the old grant's link from Settings.
    const raw = (currentGrant ? currentGrant.odCampaignUrl || "" : settings?.grant?.odCampaignUrl || "").trim();
    if (!raw) {
      alert("This grant has no Outreach Dashboard campaign link yet. Add it on the Grant page (edit this grant → Outreach Dashboard campaign URL).");
      return;
    }
    // Parse the URL and reconstruct just the campaign base:
    // https://outreachdashboard.wmflabs.org/campaigns/{slug}/anything → /campaigns/{slug}.json
    let fetchUrl;
    try {
      const u = new URL(raw);
      const parts = u.pathname.split("/").filter(Boolean); // ["campaigns", "slug", "overview"]
      if (parts.length < 2 || parts[0] !== "campaigns") throw new Error();
      fetchUrl = `${u.origin}/campaigns/${parts[1]}.json`;
    } catch {
      alert("Invalid Outreach Dashboard URL. Paste any page from your campaign, e.g. the /overview or /programs tab.");
      return;
    }
    setFetchingOD(true);
    try {
      const res  = await fetch(fetchUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const c    = data.campaign || data;

      const parseHuman = (s) => {
        if (!s) return 0;
        const n = parseFloat(String(s).replace(/,/g, ""));
        if (String(s).toLowerCase().includes("k")) return Math.round(n * 1000);
        if (String(s).toLowerCase().includes("m")) return Math.round(n * 1000000);
        return Math.round(n) || 0;
      };

      setSuggestion({
        source:          "outreach-dashboard",
        programs:        c.courses_count          || 0,
        allEditors:      c.user_count             || 0,
        articlesCreated: parseHuman(c.new_article_count_human),
        articlesEdited:  parseHuman(c.article_count_human),
        wordsAdded:      parseHuman(c.word_count_human),
        refsAdded:       parseHuman(c.references_count_human),
        commonsUploads:  parseHuman(c.upload_count_human),
      });
    } catch (err) {
      alert("Could not fetch from Outreach Dashboard: " + err.message);
    } finally {
      setFetchingOD(false);
    }
  };

  const applyODSuggestion = async () => {
    if (!suggestion || suggestion.source !== "outreach-dashboard") return;
    // Contributions only — editors are counted as people from the Participants list.
    const patch = {};
    // Map article contributions to Wikipedia project row
    // OD gives campaign totals — apply articles to Swahili Wikipedia (primary project),
    // Commons uploads to Wikimedia Commons. English Wikipedia must be entered manually.
    let appliedWikipedia = false;
    const updatedProjects = (metrics.projects || []).map(p => {
      const name = p.name.toLowerCase();
      if (!appliedWikipedia && name.includes("wikipedia") && name.includes("swahili")) {
        appliedWikipedia = true;
        return { ...p, rCreated: suggestion.articlesCreated || p.rCreated, rImproved: suggestion.articlesEdited || p.rImproved, ...stamp("od") };
      }
      if (name.includes("commons")) {
        return { ...p, rCreated: suggestion.commonsUploads || p.rCreated, ...stamp("od") };
      }
      return p;
    });
    if (updatedProjects.length) patch.projects = updatedProjects;
    await save(patch);
    setSuggestion(null);
  };

  const exportCSV = () => {
    const rows = [
      ["Metric", "Target", "Result", "% Achieved"],
      ...METRIC_ROWS.map(({ key, label }) => {
        const v = metrics[key] || { target: 0, result: 0 };
        return [label, v.target, v.result, pct(v.result, v.target) + "%"];
      }),
      [],
      ["Project", "Target created", "Target improved", "Result created", "Result improved", "% Overall"],
      ...projects.map(p => [
        p.name, p.tCreated, p.tImproved, p.rCreated, p.rImproved,
        Math.round((pct(p.rCreated, p.tCreated) + pct(p.rImproved, p.tImproved)) / 2) + "%",
      ]),
    ];
    const csv  = rows.map(r => r.map(v => `"${v}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href = url; a.download = `metrics-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const printPDF = () => {
    const indicatorRows = METRIC_ROWS.map(({ key, label }) => {
      const v = metrics[key] || { target: 0, result: 0 };
      const p2 = pct(v.result, v.target);
      const color = p2 >= 100 ? "#2d7a4f" : p2 >= 60 ? "#d97706" : "#888";
      return `<tr>
        <td>${esc(label)}</td><td style="text-align:right">${fmt(v.target)}</td>
        <td style="text-align:right">${fmt(v.result)}</td>
        <td style="text-align:right;color:${color};font-weight:700">${p2}%</td>
      </tr>`;
    }).join("");
    const projectRows = projects.map(p => {
      const pc = pct(p.rCreated, p.tCreated);
      const pi = pct(p.rImproved, p.tImproved);
      const overall = Math.round((pc + pi) / 2);
      const color = overall >= 100 ? "#2d7a4f" : overall >= 60 ? "#d97706" : "#888";
      return `<tr>
        <td>${esc(p.name)}</td>
        <td style="text-align:right">${fmt(p.tCreated)}</td><td style="text-align:right">${fmt(p.tImproved)}</td>
        <td style="text-align:right">${fmt(p.rCreated)}</td><td style="text-align:right">${fmt(p.rImproved)}</td>
        <td style="text-align:right;color:${color};font-weight:700">${overall}%</td>
      </tr>`;
    }).join("");
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Metrics Report</title>
    <style>
      body{font-family:'Segoe UI',Arial,sans-serif;font-size:13px;color:#1c2b1e;padding:32px;max-width:860px;margin:0 auto}
      h1{font-size:20px;color:#1c2b1e;border-bottom:2px solid #2d7a4f;padding-bottom:10px;margin-bottom:20px}
      h2{font-size:14px;color:#2d7a4f;margin:24px 0 10px}
      table{width:100%;border-collapse:collapse;margin-bottom:24px}
      th{background:#1c2b1e;color:#fff;padding:7px 10px;text-align:left;font-size:11px}
      td{padding:6px 10px;border-bottom:1px solid #e8e8e4}
      tr:nth-child(even)td{background:#f9f9f7}
      .no-print{text-align:center;margin-bottom:20px}
      .no-print button{padding:8px 24px;background:#2d7a4f;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:13px;margin:0 6px}
      @media print{.no-print{display:none}}
    </style></head><body>
    <div class="no-print">
      <button onclick="window.print()">Print / Save PDF</button>
      <button onclick="window.close()" style="background:#f5f4f0;color:#333;border:1px solid #ccc">Close</button>
    </div>
    <h1>Metrics Report — Wikimedians of Kilimanjaro</h1>
    <p style="font-size:12px;color:#888">Generated: ${new Date().toLocaleDateString("en-GB",{day:"2-digit",month:"long",year:"numeric"})}</p>
    <h2>Participants &amp; editors</h2>
    <table><thead><tr><th>Metric</th><th style="text-align:right">Target</th><th style="text-align:right">Result</th><th style="text-align:right">Achieved</th></tr></thead>
    <tbody>${indicatorRows}</tbody></table>
    <h2>Wikimedia project contributions</h2>
    <table><thead><tr><th>Project</th><th style="text-align:right">Target created</th><th style="text-align:right">Target improved</th><th style="text-align:right">Result created</th><th style="text-align:right">Result improved</th><th style="text-align:right">%</th></tr></thead>
    <tbody>${projectRows}</tbody></table>
    </body></html>`;
    const w = window.open("", "_blank", "width=900,height=700");
    w.document.write(html);
    w.document.close();
  };

  return (
    <div>
      <div className="page-title">Metrics</div>
      <div style={{ fontSize: 13, color: "#888", marginBottom: 20 }}>Set targets when applying. Update results throughout the grant year.</div>

      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap", alignItems: "center" }}>
        <button className="btn btn-sm btn-primary" onClick={fetchAndSuggest} disabled={fetchingAll}>
          {fetchingAll ? "Fetching from Wikimedia…" : "Fetch from Wikimedia API"}
        </button>
        <button className="btn btn-sm" onClick={fetchFromOD} disabled={fetchingOD}>
          {fetchingOD ? "Fetching from OD…" : "Fetch from Outreach Dashboard"}
        </button>
        <button className="btn btn-sm" onClick={exportCSV}>Export CSV</button>
        <button className="btn btn-sm" onClick={printPDF}>Print / PDF report</button>
      </div>

      {suggestion && suggestion.source !== "outreach-dashboard" && (
        <div className="panel" style={{ marginBottom: 16, background: "#f0f8f3", border: "1px solid #b7e0c8" }}>
          <div className="panel-title" style={{ color: "#2d7a4f", marginBottom: 8 }}>Wikimedia API results — suggested updates</div>
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap", fontSize: 13, marginBottom: 12 }}>
            <div><span style={{ color: "#888" }}>Total participants in registry:</span> <strong>{suggestion.participants}</strong></div>
            <div><span style={{ color: "#888" }}>All editors (have Wikipedia username):</span> <strong style={{ color: "#2d7a4f" }}>{suggestion.allEditors}</strong> / {suggestion.totalUsernames} checked</div>
            <div><span style={{ color: "#888" }}>New editors (marked as new):</span> <strong style={{ color: "#2563eb" }}>{suggestion.newEditors}</strong></div>
          </div>
          <div style={{ fontSize: 12, color: "#666", marginBottom: 12 }}>
            Apply these counts as result values for Participants, All editors, and New editors metrics.
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {canEdit && <button className="btn btn-sm btn-primary" onClick={applySuggestion}>Apply to metrics results</button>}
            <button className="btn btn-sm" onClick={() => setSuggestion(null)}>Dismiss</button>
          </div>
        </div>
      )}

      {activityRollup && (
        <div className="panel" style={{ marginBottom: 16, background: "#fff8f0", border: "1px solid #f0d5b0" }}>
          <div className="panel-title" style={{ color: "#b45309", marginBottom: 8 }}>Activity rollup — totals from {grantActivities.length} logged activities</div>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13, marginBottom: 12 }}>
            <div><span style={{ color: "#888" }}>Participants:</span> <strong>{fmt(activityRollup.participants)}</strong></div>
            <div><span style={{ color: "#888" }}>New editors:</span> <strong>{fmt(activityRollup.newEditors)}</strong></div>
            <div><span style={{ color: "#888" }}>Retained editors:</span> <strong>{fmt(activityRollup.retainedEditors)}</strong></div>
            <div><span style={{ color: "#888" }}>All organisers:</span> <strong>{fmt(activityRollup.organizers)}</strong></div>
            <div><span style={{ color: "#888" }}>New organisers:</span> <strong>{fmt(activityRollup.newOrganizers)}</strong></div>
            <div><span style={{ color: "#888" }}>Swahili Wikipedia created:</span> <strong>{fmt(activityRollup.createdSwahili)}</strong></div>
            <div><span style={{ color: "#888" }}>Swahili Wikipedia improved:</span> <strong>{fmt(activityRollup.improvedSwahili)}</strong></div>
            <div><span style={{ color: "#888" }}>English Wikipedia created:</span> <strong>{fmt(activityRollup.createdEnglish)}</strong></div>
            <div><span style={{ color: "#888" }}>English Wikipedia improved:</span> <strong>{fmt(activityRollup.improvedEnglish)}</strong></div>
            <div><span style={{ color: "#888" }}>Commons uploads:</span> <strong>{fmt(activityRollup.commons)}</strong></div>
            <div><span style={{ color: "#888" }}>Wikidata items:</span> <strong>{fmt(activityRollup.wikidata)}</strong></div>
          </div>
          <div style={{ fontSize: 12, color: "#666", marginBottom: 10 }}>
            People figures here are activity sums — a participant in 3 events is counted 3 times — so they're only a cross-check: participants and editors come from the Participants list below.
            This button fills <strong>organisers</strong> and <strong>project contributions</strong> only.
          </div>
          {canEdit && <button className="btn btn-sm btn-primary" style={{ background: "#b45309" }} onClick={applyActivityRollup}>Apply organisers &amp; contributions</button>}
        </div>
      )}

      {grantParticipants.length > 0 && (
        <div className="panel" style={{ marginBottom: 16, background: "#f5f8ff", border: "1px solid #c5d5f0" }}>
          <div className="panel-title" style={{ color: "#2563eb", marginBottom: 8 }}>Registry summary — from your participants list</div>
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap", fontSize: 13, marginBottom: 12 }}>
            <div><span style={{ color: "#888" }}>Total registered:</span> <strong>{registryCounts.participants}</strong></div>
            <div><span style={{ color: "#888" }}>Different people:</span> <strong>{registryCounts.people}</strong></div>
            <div><span style={{ color: "#888" }}>Returning (2+ events):</span> <strong style={{ color: "#2563eb" }}>{registryCounts.returning}</strong></div>
            <div><span style={{ color: "#888" }}>Have Wikipedia username:</span> <strong>{registryCounts.allEditors}</strong></div>
            <div><span style={{ color: "#888" }}>New editors (first time):</span> <strong style={{ color: "#2563eb" }}>{registryCounts.newEditors}</strong></div>
            <div><span style={{ color: "#888" }}>Retained editors (edited before):</span> <strong style={{ color: "#7c3aed" }}>{registryCounts.retainedEditors}</strong></div>
          </div>
          <div style={{ fontSize: 12, color: "#666", marginBottom: 10 }}>
            Editors are counted once per person (the same Wikipedia username, however it was typed). New = had never edited at their first event; retained = had edited before, or came back to another event.
            New/retained come from the "Have you edited Wikipedia before?" answer on registration forms; manual entries use the "New editor" checkbox.
          </div>
          {canEdit && (
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <button className="btn btn-sm btn-primary" style={{ background: "#2563eb" }} onClick={applyRegistryCounts}>Apply participants &amp; editors</button>
              <span style={{ fontSize: 12, color: "#666" }}>
                Fills participants, all editors and new editors{retainedFromReports ? "; retained editors stay as chosen from the monthly reports" : " and retained editors"}.
              </span>
            </div>
          )}
        </div>
      )}

      {contribReports.length > 0 && (
        <div className="panel" style={{ marginBottom: 16, background: "#f0f8f3", border: "1px solid #b7e0c8" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
            <div className="panel-title" style={{ color: "#2d7a4f", margin: 0 }}>Active contributors — from saved monthly reports</div>
            <select value={scope} onChange={e => setContribScope(e.target.value)} style={{ fontSize: 13 }}>
              {SCOPES.map(s => <option key={s.id} value={s.id}>{s.long}</option>)}
            </select>
          </div>
          {!latestContrib ? (
            <div style={{ fontSize: 13, color: "#666" }}>{currentGrant && !grantMonths
              ? "Set this grant's start and end dates on the Grant page — only reports for months inside the grant are used."
              : `No finished, saved reports for this grant's months counted as "${SCOPES.find(s => s.id === scope).long}" yet. Save them on the Active contributors page.`}</div>
          ) : (<>
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap", fontSize: 13, marginBottom: 12 }}>
            <div><span style={{ color: "#888" }}>Active in {latestContribMonth} (≥{latestContrib.threshold} articles):</span> <strong style={{ color: "#2d7a4f" }}>{latestContrib.active}</strong> of {latestContrib.checked} members</div>
            <div><span style={{ color: "#888" }}>Different people active in at least one month:</span> <strong>{contribOnce.people}</strong> ({contribOnce.months} month{contribOnce.months === 1 ? "" : "s"} saved)</div>
            <div><span style={{ color: "#888" }}>Still editing in {latestContribMonth} (1+ article):</span> <strong style={{ color: "#2563eb" }}>{latestContrib.editing}</strong></div>
            <div><span style={{ color: "#888" }}>Still edited in at least one month:</span> <strong style={{ color: "#2563eb" }}>{contribOnce.editing}</strong></div>
            {grantId && <div><span style={{ color: "#888" }}>Returning from earlier grants (retention):</span> <strong style={{ color: "#2563eb" }}>{returningMembers.length}</strong>{returningMembers.length > 0 && <> — {returningEditing} edited in this grant</>}</div>}
          </div>
          <div style={{ fontSize: 12, color: "#666", marginBottom: 10 }}>
            Counts come from reports saved on the Active contributors page (all wikis together). Save each month's report there first.
            {scope === "events" ? " Only edits made in Kilimanjaro events are counted — the result of our own programs." : " Every edit on the wiki is counted, including edits in other groups' events."}
            "Still editing" means at least 1 different article that month — a good measure of retained members.
          </div>
          {canEdit && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className="btn btn-sm btn-primary" onClick={() => applyActiveContributors(latestContrib.active)}>Use latest month ({latestContrib.active})</button>
              <button className="btn btn-sm" onClick={() => applyActiveContributors(contribOnce.people)}>Use at least once ({contribOnce.people})</button>
              <button className="btn btn-sm" style={{ color: "#2563eb" }} onClick={() => applyRetainedFromReports(latestContrib.editing)}>Retained editors = still editing ({latestContrib.editing})</button>
              {grantId && returningMembers.length > 0 && (
                <button className="btn btn-sm" style={{ color: "#2563eb" }} onClick={() => applyRetainedFromReports(returningEditing)}
                  title="Members from earlier grants who edited at least once in this grant">Retained editors = returning & editing ({returningEditing})</button>
              )}
            </div>
          )}
          </>)}
        </div>
      )}

      {suggestion && suggestion.source === "outreach-dashboard" && (
        <div className="panel" style={{ marginBottom: 16, background: "#f0f8f3", border: "1px solid #b7e0c8" }}>
          <div className="panel-title" style={{ color: "#2d7a4f", marginBottom: 8 }}>Outreach Dashboard — live campaign stats</div>
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap", fontSize: 13, marginBottom: 12 }}>
            <div><span style={{ color: "#888" }}>Programs:</span> <strong>{suggestion.programs}</strong></div>
            <div><span style={{ color: "#888" }}>All editors:</span> <strong style={{ color: "#2d7a4f" }}>{fmt(suggestion.allEditors)}</strong></div>
            <div><span style={{ color: "#888" }}>Articles created:</span> <strong>{fmt(suggestion.articlesCreated)}</strong></div>
            <div><span style={{ color: "#888" }}>Articles edited:</span> <strong>{fmt(suggestion.articlesEdited)}</strong></div>
            <div><span style={{ color: "#888" }}>Words added:</span> <strong>{fmt(suggestion.wordsAdded)}</strong></div>
            <div><span style={{ color: "#888" }}>References added:</span> <strong>{fmt(suggestion.refsAdded)}</strong></div>
            <div><span style={{ color: "#888" }}>Commons uploads:</span> <strong>{fmt(suggestion.commonsUploads)}</strong></div>
          </div>
          <div style={{ fontSize: 12, color: "#666", marginBottom: 12 }}>
            Applies: articles to the Swahili Wikipedia result columns and Commons uploads to the Commons result. Editors are counted from the Participants list; English Wikipedia is entered by hand.
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {canEdit && <button className="btn btn-sm btn-primary" onClick={applyODSuggestion}>Apply to metrics results</button>}
            <button className="btn btn-sm" onClick={() => setSuggestion(null)}>Dismiss</button>
          </div>
        </div>
      )}

      {saved && <div style={{ background: "#e6f4ec", border: "1px solid #b7e0c8", borderRadius: 8, padding: "8px 14px", fontSize: 13, marginBottom: 16, color: "#2d7a4f" }}>✓ Metrics saved.</div>}

      <div style={{ fontSize: 12, color: "#888", marginBottom: 10 }}>
        Each result shows where it came from. Every box above fills only its own figures, so applying one never replaces another's: participants &amp; editors ← Participants list; active contributors and retained editors (if chosen) ← monthly reports; organisers &amp; contributions ← activity rollup or Outreach Dashboard. You can always type a number yourself.
      </div>

      <fieldset disabled={!canEdit} style={{ border: "none", padding: 0, margin: 0 }}>
        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">Participants &amp; editors</div>
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead><tr><th>Metric</th><th>Target</th><th>Result</th><th>Achieved</th></tr></thead>
              <tbody>
                {METRIC_ROWS.map(({ key, label }) => {
                  const val = metrics[key] || { target: 0, result: 0 };
                  const p   = pct(val.result, val.target);
                  const cls = p >= 100 ? "badge-green" : p >= 60 ? "badge-amber" : "badge-gray";
                  return (
                    <tr key={key}>
                      <td style={{ fontWeight: 500 }}>{label}</td>
                      <td><input key={`${key}-t-${val.target}`} type="number" min="0" defaultValue={val.target} onBlur={e => setIndicator(key, "target", e.target.value)} style={{ width: 90 }} /></td>
                      <td>
                        <input key={`${key}-r-${val.result}`} type="number" min="0" defaultValue={val.result} onBlur={e => setIndicator(key, "result", e.target.value)} style={{ width: 90 }} />
                        <SourceNote m={val} />
                      </td>
                      <td><span className={`badge ${cls}`}>{p}%</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <div className="panel-title">Wikimedia project contributions</div>
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead><tr><th>Project</th><th>Target created</th><th>Target improved</th><th>Result created</th><th>Result improved</th><th>%</th></tr></thead>
              <tbody>
                {projects.map(p => {
                  const pc = pct(p.rCreated, p.tCreated);
                  const pi = pct(p.rImproved, p.tImproved);
                  const overall = Math.round((pc + pi) / 2);
                  const cls = overall >= 100 ? "badge-green" : overall >= 60 ? "badge-amber" : "badge-gray";
                  return (
                    <tr key={p.name}>
                      <td style={{ fontWeight: 500 }}>{p.name}</td>
                      <td><input key={`${p.name}-tc-${p.tCreated}`}  type="number" min="0" defaultValue={p.tCreated}  onBlur={e => setProject(p.name, "tCreated",  e.target.value)} style={{ width: 80 }} /></td>
                      <td><input key={`${p.name}-ti-${p.tImproved}`} type="number" min="0" defaultValue={p.tImproved} onBlur={e => setProject(p.name, "tImproved", e.target.value)} style={{ width: 80 }} /></td>
                      <td><input key={`${p.name}-rc-${p.rCreated}`}  type="number" min="0" defaultValue={p.rCreated}  onBlur={e => setProject(p.name, "rCreated",  e.target.value)} style={{ width: 80 }} /></td>
                      <td>
                        <input key={`${p.name}-ri-${p.rImproved}`} type="number" min="0" defaultValue={p.rImproved} onBlur={e => setProject(p.name, "rImproved", e.target.value)} style={{ width: 80 }} />
                        <SourceNote m={p} />
                      </td>
                      <td><span className={`badge ${cls}`}>{overall}%</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </fieldset>

      {!canEdit && <div style={{ fontSize: 12, color: "#aaa", marginTop: 12 }}>Metrics can be edited by Coordinator or Admin.</div>}
    </div>
  );
}
