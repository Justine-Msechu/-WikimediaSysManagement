// Insights — what our data means: definitions, our share of Swahili Wikipedia,
// the event → editor funnel, patterns (correlations) and key findings ready to
// share in English and Kiswahili. Read-only: nothing is saved.
// Logic: utils/insights.js (tested); whole-wiki figures: utils/wikiStats.js.
import React, { useEffect, useMemo, useState } from "react";
import { listenParticipants } from "../services/participantService";
import { listenPrograms } from "../services/programService";
import { listenForms, getAllRegistrations } from "../services/registrationService";
import { listenCommunityMembers, listenContributorReports, listenContributorEvents } from "../services/contributorService";
import { participantsForGrant, grantMonthRange } from "../utils/grantScope";
import { DEFAULT_WIKI, userKey, lastFullMonth, shiftMonth } from "../utils/wikiContribs";
import { fetchWikiTrend, fetchTopEditors } from "../utils/wikiStats";
import {
  monthsBetween, monthText, wikiActivity, eventsByMonth, peopleJourneys, growthFunnel, shareByMonth,
  findPatterns, genderRetention, seasons, keyFindings, DEFINITIONS, STRENGTHS, STILL_AFTER,
} from "../utils/insights";
import { esc, openPrintWindow } from "../utils/contributorPrint";

const WIKI = DEFAULT_WIKI;   // Swahili Wikipedia
const GREEN = "#2d7a4f", BLUE = "#2563eb", GRAY = "#9ca3af";

const PERIODS = [
  { id: "grant", en: "This grant" },
  { id: "12",    en: "Last 12 months" },
  { id: "24",    en: "Last 24 months" },
];

function periodRange(period, grant) {
  const last = lastFullMonth();
  if (period === "grant") {
    const g = grantMonthRange(grant);
    if (g && g.start <= last) return { start: g.start, end: g.end < last ? g.end : last, grant: true };
  }
  const n = period === "24" ? 24 : 12;
  return { start: shiftMonth(last, -(n - 1)), end: last, grant: false };
}

const shortMonth = (m) => {
  const [y, mm] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mm - 1, 1)).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
};

// ── Small charts (inline SVG, no library) ─────────────────────────────────────
function ShareChart({ rows }) {
  if (!rows.length) return null;
  // Narrow for a few months so the text stays readable on phones.
  const W = Math.min(640, Math.max(340, rows.length * 40)), H = 200, P = { l: 34, r: 8, t: 10, b: 34 };
  const max = Math.max(10, ...rows.map(r => Math.max(r.peoplePct, r.editsPct)));
  const top = Math.ceil(max / 10) * 10;
  const bw = (W - P.l - P.r) / rows.length;
  const y = (v) => P.t + (H - P.t - P.b) * (1 - v / top);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Our share of active editors and edits per month">
      {[0, top / 2, top].map(v => (
        <g key={v}>
          <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke="#e5e7eb" />
          <text x={P.l - 6} y={y(v) + 4} fontSize="10" textAnchor="end" fill="#888">{v}%</text>
        </g>
      ))}
      {rows.map((r, i) => {
        const x = P.l + i * bw, w = Math.max(2, bw / 2 - 3);
        return (
          <g key={r.month}>
            <rect x={x + 2} y={y(r.peoplePct)} width={w} height={y(0) - y(r.peoplePct)} fill={GREEN} rx="2"><title>{`${monthText(r.month)}: ${r.peoplePct}% of active editors`}</title></rect>
            <rect x={x + 2 + w + 2} y={y(r.editsPct)} width={w} height={y(0) - y(r.editsPct)} fill={BLUE} rx="2"><title>{`${monthText(r.month)}: ${r.editsPct}% of article edits`}</title></rect>
            {(rows.length <= 12 || i % 2 === 0) && <text x={x + bw / 2} y={H - P.b + 14} fontSize="10" textAnchor="middle" fill="#666">{shortMonth(r.month)}</text>}
          </g>
        );
      })}
    </svg>
  );
}

function Scatter({ points, xLabel, yLabel, unusual = [] }) {
  if (points.length < 2) return <div className="empty" style={{ padding: 16 }}>Not enough data to draw yet.</div>;
  const W = 320, H = 200, P = { l: 40, r: 10, t: 10, b: 36 };
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const [x0, x1] = [Math.min(0, ...xs), Math.max(1, ...xs)];
  const [y0, y1] = [Math.min(0, ...ys), Math.max(1, ...ys)];
  const sx = (v) => P.l + (W - P.l - P.r) * ((v - x0) / (x1 - x0 || 1));
  const sy = (v) => P.t + (H - P.t - P.b) * (1 - (v - y0) / (y1 - y0 || 1));
  // Jitter people charts (many identical points) a little so they stay visible.
  const jitter = (i) => (points.length > 15 ? ((i * 37) % 7) - 3 : 0);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label={`${yLabel} against ${xLabel}`}>
      <line x1={P.l} x2={W - P.r} y1={H - P.b} y2={H - P.b} stroke="#d1d5db" />
      <line x1={P.l} x2={P.l} y1={P.t} y2={H - P.b} stroke="#d1d5db" />
      <text x={P.l - 4} y={P.t + 8} fontSize="9" textAnchor="end" fill="#888">{Math.round(y1).toLocaleString("en-GB")}</text>
      <text x={P.l - 4} y={H - P.b} fontSize="9" textAnchor="end" fill="#888">{Math.round(y0)}</text>
      <text x={P.l} y={H - P.b + 12} fontSize="9" fill="#888">{Math.round(x0)}</text>
      <text x={W - P.r} y={H - P.b + 12} fontSize="9" textAnchor="end" fill="#888">{Math.round(x1).toLocaleString("en-GB")}</text>
      <text x={(P.l + W - P.r) / 2} y={H - 6} fontSize="10" textAnchor="middle" fill="#555">{xLabel}</text>
      <text x={12} y={(P.t + H - P.b) / 2} fontSize="10" textAnchor="middle" fill="#555" transform={`rotate(-90 12 ${(P.t + H - P.b) / 2})`}>{yLabel}</text>
      {points.map((p, i) => (
        <circle key={i} cx={sx(p.x) + jitter(i)} cy={sy(p.y) + jitter(i + 3)} r="4"
          fill={unusual.includes(p.label) ? "#d97706" : GREEN} fillOpacity="0.65" stroke="#fff" strokeWidth="1">
          <title>{`${/^\d{4}-\d{2}$/.test(p.label) ? monthText(p.label) : p.label}: ${p.x}, ${p.y}`}</title>
        </circle>
      ))}
    </svg>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function Insights({ grantId = "", currentGrant, firstGrantId = "" }) {
  const [participants, setParticipants] = useState([]);
  const [programs, setPrograms]         = useState([]);
  const [forms, setForms]               = useState([]);
  const [registrations, setRegs]        = useState([]);
  const [members, setMembers]           = useState([]);
  const [reports, setReports]           = useState([]);
  const [events, setEvents]             = useState([]);
  const [period, setPeriod]             = useState("grant");
  const [lang, setLang]                 = useState("en");
  const [skipUnusual, setSkipUnusual]   = useState(false);
  const [trend, setTrend]               = useState([]);
  const [topByMonth, setTop]            = useState(new Map());
  const [loading, setLoading]           = useState(false);
  const [error, setError]               = useState("");
  const [copied, setCopied]             = useState("");

  useEffect(() => {
    const u = [listenParticipants(setParticipants), listenPrograms(setPrograms), listenForms(setForms),
      listenCommunityMembers(setMembers), listenContributorReports(setReports), listenContributorEvents(setEvents)];
    getAllRegistrations().then(setRegs).catch(() => {});
    return () => u.forEach(f => f());
  }, []);

  const range = periodRange(period, currentGrant);

  // Whole-wiki figures + top editors for every month of the period.
  useEffect(() => {
    let live = true;
    setLoading(true); setError("");
    (async () => {
      try {
        const rows = await fetchWikiTrend(WIKI, range.start, range.end);
        const map = new Map();
        const months = rows.map(r => r.month);
        for (let i = 0; i < months.length; i += 6) {
          const lists = await Promise.all(months.slice(i, i + 6).map(m => fetchTopEditors(WIKI, m)));
          lists.forEach((l, j) => { if (l.length) map.set(months[i + j], l); });
        }
        if (live) { setTrend(rows); setTop(map); }
      } catch (e) {
        if (live) setError(`Could not reach Wikimedia statistics: ${e.message}. Figures from our own data are still shown.`);
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; };
  }, [range.start, range.end]);

  const data = useMemo(() => {
    const inPeriod = (m) => m >= range.start && m <= range.end;
    const scoped = range.grant ? participantsForGrant(participants, programs, grantId, { forms, firstGrantId }) : participants;
    const scopedEvents = events.filter(e => inPeriod((e.start || "").slice(0, 7)));
    const people = peopleJourneys({ participants: scoped, registrations, forms, events: scopedEvents, inPeriod });
    const activity = wikiActivity({ reports, topByMonth, wiki: WIKI });
    const evCount = eventsByMonth({ forms, events });
    const months = trend.filter(r => inPeriod(r.month)).map(r => ({ ...r, events: evCount.get(r.month) || 0 }));
    const memberKeys = new Set(members.map(m => userKey(m.wikimediaUsername)).filter(Boolean));
    const share = shareByMonth(months, topByMonth, memberKeys);
    const funnel = growthFunnel(people, activity, range.end);
    const patterns = findPatterns({ months, share, people, activity, lastMonth: range.end, skipUnusual });
    const gender = genderRetention(funnel, activity, range.end);
    const season = seasons(months);
    const findings = keyFindings({ share, funnel, patterns, gender, season });
    return { people, months, share, funnel, patterns, gender, season, findings };
  }, [participants, programs, forms, registrations, members, reports, events, trend, topByMonth, range.start, range.end, range.grant, grantId, firstGrantId, skipUnusual]);

  const copy = async (id, text) => {
    try { await navigator.clipboard.writeText(text); setCopied(id); setTimeout(() => setCopied(""), 1500); }
    catch { alert("Could not copy. Select the text and copy it by hand."); }
  };
  const allText = data.findings.map(f => `• ${f[lang]}`).join("\n");
  const periodText = `${monthText(range.start, lang)} – ${monthText(range.end, lang)}`;

  const print = () => {
    const t = lang === "sw"
      ? { title: "Maarifa ya jamii", findings: "Matokeo muhimu", defs: "Maana ya takwimu" }
      : { title: "Community insights", findings: "Key findings", defs: "What the numbers mean" };
    openPrintWindow(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(t.title)}</title>
      <style>body{font-family:system-ui,sans-serif;max-width:760px;margin:32px auto;padding:0 20px;color:#222;line-height:1.55}
      h1{font-size:22px;margin:0}h2{font-size:16px;margin:24px 0 8px;color:#2d7a4f}.sub{color:#666;font-size:13px}
      li{margin-bottom:8px}dt{font-weight:600;margin-top:8px}dd{margin:2px 0 0 0;color:#444;font-size:14px}
      .no-print{margin:16px 0}@media print{.no-print{display:none}}</style></head><body>
      <div class="no-print"><button onclick="window.print()">Print / Save PDF</button></div>
      <h1>${esc(t.title)}: Wikimedia Community Kilimanjaro</h1><div class="sub">${esc(periodText)}</div>
      <h2>${esc(t.findings)}</h2><ul>${data.findings.map(f => `<li>${esc(f[lang])}</li>`).join("")}</ul>
      <h2>${esc(t.defs)}</h2><dl>${DEFINITIONS.map(d => `<dt>${esc(d.term[lang])}</dt><dd>${esc(d[lang])}</dd>`).join("")}</dl>
      </body></html>`);
  };

  const funnelMax = Math.max(1, data.funnel.steps[0].count);
  const latestShare = data.share[data.share.length - 1];

  return (
    <div>
      <div className="page-title">Insights</div>
      <div className="page-sub">What our data says about Swahili Wikipedia and our community: patterns, links between figures and findings ready to share.</div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}>
        <span style={{ fontSize: 13, color: "#666" }}>Period:</span>
        {PERIODS.map(p => (
          <button key={p.id} className={`btn btn-sm ${period === p.id ? "btn-primary" : ""}`} onClick={() => setPeriod(p.id)}>{p.en}</button>
        ))}
        <span style={{ fontSize: 12, color: "#888" }}>{periodText}{period === "grant" && !range.grant ? " (the grant hasn't started, so the last 12 months)" : ""}</span>
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 13, color: "#666" }}>Language:</span>
        <button className={`btn btn-sm ${lang === "en" ? "btn-primary" : ""}`} onClick={() => setLang("en")}>English</button>
        <button className={`btn btn-sm ${lang === "sw" ? "btn-primary" : ""}`} onClick={() => setLang("sw")}>Kiswahili</button>
      </div>
      {loading && <div className="alert alert-info">Loading figures from Wikimedia Statistics…</div>}
      {error && <div className="alert alert-warn">{error}</div>}

      {/* ── Key findings ── */}
      <div className="panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          <div className="panel-title" style={{ margin: 0 }}>{lang === "sw" ? "Matokeo muhimu" : "Key findings"}</div>
          <div className="btn-row" style={{ margin: 0 }}>
            <button className="btn btn-sm" onClick={() => copy("all", allText)} disabled={!data.findings.length}>{copied === "all" ? "✓ Copied" : "Copy all"}</button>
            <button className="btn btn-sm" onClick={print} disabled={!data.findings.length}>🖨 Print / PDF</button>
          </div>
        </div>
        {data.findings.length === 0 ? (
          <div className="empty">No findings yet for this period. They appear as Wikimedia figures, participants and monthly reports come in.</div>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 0, listStyle: "none" }}>
            {data.findings.map(f => (
              <li key={f.id} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 0", borderTop: "1px solid #f0f0ec" }}>
                <div style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: 1.55 }}>{f[lang]}</div>
                <button className="btn btn-sm" style={{ flexShrink: 0 }} onClick={() => copy(f.id, f[lang])}>{copied === f.id ? "✓" : "Copy"}</button>
              </li>
            ))}
          </ul>
        )}
        <div style={{ fontSize: 12, color: "#888", marginTop: 8 }}>
          For the final report (Q1, Q6), donor report, newsletter and social posts. A link between two figures is not proof that one causes the other.
        </div>
      </div>

      {/* ── Our share ── */}
      <div className="panel">
        <div className="panel-title">Our share of Swahili Wikipedia</div>
        {data.share.length === 0 ? (
          <div className="empty">{loading ? "Loading…" : "No Wikimedia figures for this period yet."}</div>
        ) : (
          <>
            {latestShare && (
              <div className="card-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", marginBottom: 12 }}>
                {[
                  [`Active editors, ${shortMonth(latestShare.month)}`, latestShare.active.toLocaleString("en-GB"), ""],
                  ["Of them, our members", `${latestShare.activeMembers} (${latestShare.peoplePct}%)`, "green"],
                  ["Our part of article edits", `${latestShare.editsPct}%`, "blue"],
                ].map(([label, value, color]) => (
                  <div key={label} className="stat-card"><div className="stat-label">{label}</div><div className={`stat-value ${color}`}>{value}</div></div>
                ))}
              </div>
            )}
            <ShareChart rows={data.share} />
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 12, color: "#555", marginTop: 6 }}>
              <span><span style={{ display: "inline-block", width: 10, height: 10, background: GREEN, borderRadius: 2, marginRight: 6 }} />Our members among active editors</span>
              <span><span style={{ display: "inline-block", width: 10, height: 10, background: BLUE, borderRadius: 2, marginRight: 6 }} />Our members' part of article edits</span>
            </div>
          </>
        )}
      </div>

      {/* ── Funnel ── */}
      <div className="panel">
        <div className="panel-title">From event to editor</div>
        <div style={{ fontSize: 12, color: "#888", marginBottom: 12 }}>
          Each person counted once (same username, email or name). Editing is seen in our saved monthly reports (community members) and
          Wikimedia's top editors lists, so people who aren't members yet and edited very little may be missed.
        </div>
        {data.funnel.steps[0].count === 0 ? <div className="empty">No event participants in this period yet.</div> : (
          <div style={{ display: "grid", gap: 8 }}>
            {data.funnel.steps.map(s => {
              const base = s.of ?? funnelMax;
              const w = Math.round((s.count / funnelMax) * 100);
              return (
                <div key={s.id} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 3 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13 }}>
                    <span>{s[lang]}</span>
                    <b style={{ whiteSpace: "nowrap" }}>{s.count.toLocaleString("en-GB")}{s.of !== undefined ? ` of ${s.of}` : ""} <span style={{ color: "#888", fontWeight: 400 }}>({base ? Math.round((s.count / base) * 100) : 0}%)</span></b>
                  </div>
                  <div style={{ height: 10, background: "#f0f0ec", borderRadius: 5 }}>
                    <div style={{ width: `${w}%`, height: "100%", background: s.id === "still" || s.id === "active" ? GREEN : "#4a9e6b", opacity: s.id === "took" ? 0.5 : 1, borderRadius: 5 }} />
                  </div>
                </div>
              );
            })}
            <div style={{ fontSize: 12, color: "#888" }}>
              "Still editing" counts only people whose first event was at least {STILL_AFTER} months before {monthText(range.end)}.
            </div>
          </div>
        )}
      </div>

      {/* ── Patterns ── */}
      <div className="panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
          <div className="panel-title" style={{ margin: 0 }}>Patterns: do these figures move together?</div>
          <label style={{ fontSize: 13, display: "flex", alignItems: "center", gap: 6 }}>
            <input type="checkbox" checked={skipUnusual} onChange={e => setSkipUnusual(e.target.checked)} /> Leave out unusual months
          </label>
        </div>
        <div style={{ fontSize: 12, color: "#888", marginBottom: 12 }}>
          r runs from −1 to +1: 0.5 or more (either way) = strong link, 0.3–0.5 = some link. Patterns over months need at least 10 months
          (try "Last 24 months"); patterns over people need at least 20 people. Unusual months are shown in orange.
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 14 }}>
          {data.patterns.map(p => (
            <div key={p.id} style={{ border: "1px solid #e8e8e4", borderRadius: 10, padding: 12, minWidth: 0 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start", marginBottom: 6 }}>
                <b style={{ fontSize: 13 }}>{p.title[lang]}</b>
                <span className={`badge ${STRENGTHS[p.strength].badge}`} style={{ whiteSpace: "nowrap" }}>{STRENGTHS[p.strength][lang]}</span>
              </div>
              <Scatter points={p.points} xLabel={p.xLabel} yLabel={p.yLabel} unusual={p.unusual} />
              <div style={{ fontSize: 13, color: "#444", marginTop: 6, lineHeight: 1.5 }}>{p.text[lang]}</div>
              {p.unusual.length > 0 && (
                <div style={{ fontSize: 12, color: "#b06a00", marginTop: 4 }}>
                  Unusual: {p.unusual.map(m => monthText(m)).join(", ")}{skipUnusual ? " (left out)" : ""}
                </div>
              )}
            </div>
          ))}
          <div style={{ border: "1px solid #e8e8e4", borderRadius: 10, padding: 12, minWidth: 0 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
              <b style={{ fontSize: 13 }}>{lang === "sw" ? "Wanawake na wanaume: kuendelea kuhariri" : "Women and men: still editing"}</b>
              {!data.gender.enough && <span className="badge badge-amber">{STRENGTHS.few[lang]}</span>}
            </div>
            {data.gender.groups.map(g => (
              <div key={g.id} style={{ marginBottom: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                  <span>{g[lang]}</span><b>{g.rate}% <span style={{ color: "#888", fontWeight: 400 }}>({g.still} of {g.n})</span></b>
                </div>
                <div style={{ height: 8, background: "#f0f0ec", borderRadius: 4 }}><div style={{ width: `${g.rate}%`, height: "100%", background: g.id === "women" ? GREEN : BLUE, borderRadius: 4 }} /></div>
              </div>
            ))}
            <div style={{ fontSize: 12, color: "#888" }}>Still editing {STILL_AFTER}+ months after their first event. Needs at least 5 in each group.</div>
          </div>
        </div>
      </div>

      {/* ── Month by month (the data behind the patterns) ── */}
      {data.months.length > 0 && (
        <div className="panel">
          <div className="panel-title">Month by month</div>
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead><tr><th>Month</th><th>Our events</th><th>Active editors</th><th>Our members active</th><th>Article edits</th><th>Our part</th><th>New articles</th><th>New accounts</th></tr></thead>
              <tbody>
                {[...data.months].reverse().map(m => {
                  const s = data.share.find(x => x.month === m.month);
                  return (
                    <tr key={m.month}>
                      <td>{monthText(m.month)}</td><td>{m.events}</td><td>{m.active.toLocaleString("en-GB")}</td>
                      <td>{s ? `${s.activeMembers} (${s.peoplePct}%)` : "—"}</td><td>{m.edits.toLocaleString("en-GB")}</td>
                      <td>{s ? `${s.editsPct}%` : "—"}</td><td>{m.newPages.toLocaleString("en-GB")}</td><td>{m.newAccounts.toLocaleString("en-GB")}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Definitions ── */}
      <div className="panel">
        <div className="panel-title">{lang === "sw" ? "Maana ya takwimu" : "What the numbers mean"}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
          {DEFINITIONS.map(d => (
            <div key={d.term.en} style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>{d.term[lang]}</div>
              <div style={{ fontSize: 13, color: "#555", lineHeight: 1.5 }}>{d[lang]}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
