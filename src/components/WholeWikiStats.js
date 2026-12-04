// Active contributors → "Whole wiki" tab: official monthly figures for the
// whole project (everyone, not only our members) from Wikimedia Statistics,
// the month's top 100 editors marked Member / Not a member, and our share.
// Nothing is saved — Wikimedia keeps every past month (utils/wikiStats.js).
import React, { useEffect, useMemo, useState } from "react";
import { WIKIS, DEFAULT_WIKI, wikiInfo, userKey, lastFullMonth, shiftMonth } from "../utils/wikiContribs";
import { LEVELS, ACTIVE_MIN_EDITS, fetchWikiTrend, fetchTopEditors, compareWithMembers } from "../utils/wikiStats";
import { addAudit, AUDIT_ACTIONS } from "../services/auditService";

const n = (v) => Number(v || 0).toLocaleString("en-GB");
const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : "—");

function monthLabel(month) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

function contribsLink(wiki, username) {
  return `https://${wiki}/wiki/Special:Contributions/${encodeURIComponent(username.replace(/ /g, "_"))}`;
}

// Months to show: the grant's months up to the last finished one, else the last 12.
function monthsFor(monthRange) {
  const last = lastFullMonth();
  const end = monthRange && monthRange.end < last ? monthRange.end : last;
  const start = monthRange ? monthRange.start : shiftMonth(last, -11);
  if (start > end) return { start: shiftMonth(last, -11), end: last, outside: true };
  return { start, end, outside: false };
}

export default function WholeWikiStats({ members, nameFor, addMembers, monthRange, profile, canEdit, showToast }) {
  const [wiki, setWiki]       = useState(DEFAULT_WIKI);
  const [trend, setTrend]     = useState([]);
  const [month, setMonth]     = useState("");
  const [top, setTop]         = useState([]);
  const [loading, setLoading] = useState(false);
  const [topLoading, setTopLoading] = useState(false);
  const [error, setError]     = useState("");
  const [filter, setFilter]   = useState("all");
  const [adding, setAdding]   = useState("");
  const [reload, setReload]   = useState(0);
  const [showAll, setShowAll] = useState(false);
  const FIRST = 25;
  const info = wikiInfo(wiki);
  const range = monthsFor(monthRange);

  // Trend for the whole range; pick the latest published month.
  useEffect(() => {
    let live = true;
    setLoading(true); setError(""); setTrend([]); setTop([]);
    fetchWikiTrend(wiki, range.start, range.end)
      .then(rows => { if (!live) return; setTrend(rows); setMonth(m => (rows.some(r => r.month === m) ? m : rows[rows.length - 1]?.month || "")); })
      .catch(e => live && setError(`Could not reach Wikimedia statistics: ${e.message}`))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [wiki, range.start, range.end, reload]);

  useEffect(() => {
    if (!month) return undefined;
    let live = true;
    setTopLoading(true); setTop([]);
    fetchTopEditors(wiki, month)
      .then(list => live && setTop(list))
      .catch(e => live && setError(`Could not load the top editors: ${e.message}`))
      .finally(() => live && setTopLoading(false));
    return () => { live = false; };
  }, [wiki, month, reload]);

  const memberKeys = useMemo(() => new Set(members.map(m => userKey(m.wikimediaUsername)).filter(Boolean)), [members]);
  const memberName = useMemo(() => new Map(members.map(m => [userKey(m.wikimediaUsername), m.name])), [members]);
  const row = trend.find(r => r.month === month);
  const cmp = useMemo(() => compareWithMembers(top, memberKeys, row), [top, memberKeys, row]);
  const shown = cmp.rows.filter(r => filter === "all" || (filter === "members" ? r.isMember : !r.isMember));
  const notPublished = !loading && !error && trend.length > 0 && trend[trend.length - 1].month < range.end;

  const addOne = async (username) => {
    setAdding(username);
    try {
      await addMembers([{ name: nameFor(username), wikimediaUsername: username, isActive: true, source: "whole wiki" }]);
      await addAudit(profile, AUDIT_ACTIONS.CREATE, "contributors", {
        recordTitle: username,
        details: `Added ${username} to community members from the ${info.label} top editors of ${monthLabel(month)}`,
      });
      showToast(`${username} added to community members.`);
    } catch (e) {
      alert(`Could not add ${username}: ${e.message}`);
    } finally {
      setAdding("");
    }
  };

  return (
    <div>
      <div className="panel">
        <div className="panel-title">Whole {info.label}: everyone who edited</div>
        <div style={{ fontSize: 13, color: "#555", marginBottom: 12, lineHeight: 1.5 }}>
          Official monthly figures from <a href="https://stats.wikimedia.org/" target="_blank" rel="noreferrer">Wikimedia Statistics</a> for
          everyone on the project, not only our members. Registered editors only (bots and edits without an account are left out); edits on {info.unit}.
          Wikimedia's <b>active editor</b> = {ACTIVE_MIN_EDITS}+ edits in a month. That's a different measure from our own
          active contributor ({info.threshold}+ different {info.unit}, the other tabs). Each month is published a few days after it ends.
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div className="field" style={{ margin: 0, minWidth: 0, flex: "1 1 180px", maxWidth: 260 }}>
            <label>Project</label>
            <select value={wiki} onChange={e => setWiki(e.target.value)}>
              {WIKIS.map(w => <option key={w.id} value={w.id}>{w.label}</option>)}
            </select>
          </div>
          <div className="field" style={{ margin: 0, minWidth: 0, flex: "1 1 160px", maxWidth: 220 }}>
            <label>Month</label>
            <select value={month} onChange={e => setMonth(e.target.value)} disabled={!trend.length}>
              {[...trend].reverse().map(r => <option key={r.month} value={r.month}>{monthLabel(r.month)}</option>)}
            </select>
          </div>
          <button className="btn btn-sm" onClick={() => setReload(x => x + 1)} disabled={loading}>{loading ? "Loading…" : "↻ Refresh"}</button>
        </div>
        {range.outside && <div className="alert alert-info" style={{ marginTop: 12 }}>This grant hasn't started yet, so the last 12 months are shown.</div>}
        {notPublished && (
          <div className="alert alert-info" style={{ marginTop: 12 }}>
            Wikimedia hasn't published {monthLabel(range.end)} yet. It usually appears in the first days of the next month.
          </div>
        )}
        {error && <div className="alert alert-error" style={{ marginTop: 12 }}>{error}</div>}
        {!loading && !error && trend.length === 0 && (
          <div className="empty" style={{ marginTop: 12 }}>No figures published for {monthLabel(range.start)} – {monthLabel(range.end)} yet.</div>
        )}
      </div>

      {row && (
        <>
          <div className="card-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", marginBottom: 16 }}>
            {[
              ["Active editors (5+ edits)", n(row.active), "green"],
              ["Very active (100+ edits)", n(row.veryActive), "blue"],
              ["Everyone who edited", n(row.allEditors), ""],
              [`Edits on ${info.unit}`, n(row.edits), ""],
              [`New ${info.unit}`, n(row.newPages), ""],
              ["New accounts", n(row.newAccounts), ""],
            ].map(([label, value, color]) => (
              <div key={label} className="stat-card">
                <div className="stat-label">{label}</div>
                <div className={`stat-value ${color}`}>{value}</div>
              </div>
            ))}
          </div>

          {top.length > 0 && (
            <div className={`alert ${cmp.activeMembers ? "alert-success" : "alert-info"}`} style={{ lineHeight: 1.6 }}>
              <b>Our members in {monthLabel(month)}:</b> {cmp.activeMembers} of the {n(row.active)} active editors
              ({pct(cmp.activeMembers, row.active)}) were our community members; {cmp.activeOthers} active editors aren't members yet.
              Our members made {n(cmp.memberEdits)} of the {n(row.edits)} edits on {info.unit} ({pct(cmp.memberEdits, row.edits)}).
              {cmp.listCut && " Wikimedia lists only the top 100 editors, so a few members below them may be missing from this count."}
            </div>
          )}

          <div className="panel">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
              <div className="panel-title" style={{ margin: 0 }}>Top editors: {monthLabel(month)}</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {[["all", `All (${cmp.rows.length})`], ["members", `Members (${cmp.rows.filter(r => r.isMember).length})`], ["others", `Not members (${cmp.rows.filter(r => !r.isMember).length})`]].map(([id, label]) => (
                  <button key={id} className={`btn btn-sm ${filter === id ? "btn-primary" : ""}`} onClick={() => setFilter(id)}>{label}</button>
                ))}
              </div>
            </div>
            <div style={{ fontSize: 12, color: "#888", marginBottom: 10 }}>
              Up to 100 people with the most edits on {info.unit} that month. Edits are counted by Wikimedia (every edit, not different {info.unit}).
            </div>
            {topLoading ? <div className="empty">Loading top editors…</div> : shown.length === 0 ? (
              <div className="empty">{cmp.rows.length ? "Nobody in this group." : "No list published for this month yet."}</div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table>
                  <thead><tr><th>#</th><th>Username</th><th>Edits</th><th>Status</th>{canEdit && <th></th>}</tr></thead>
                  <tbody>
                    {(showAll ? shown : shown.slice(0, FIRST)).map(r => {
                      const name = memberName.get(r.username.toLowerCase());
                      return (
                        <tr key={r.username}>
                          <td>{r.rank}</td>
                          <td>
                            <a href={contribsLink(wiki, r.username)} target="_blank" rel="noreferrer">{r.username}</a>
                            {name && name !== r.username && <div style={{ fontSize: 12, color: "#888" }}>{name}</div>}
                          </td>
                          <td>{n(r.edits)}{r.edits < ACTIVE_MIN_EDITS && <span style={{ fontSize: 11, color: "#999" }}> (not active)</span>}</td>
                          <td>{r.isMember ? <span className="badge badge-green">Our member</span> : <span className="badge badge-gray">Not a member</span>}</td>
                          {canEdit && (
                            <td>
                              {!r.isMember && (
                                <button className="btn btn-sm" disabled={adding === r.username} onClick={() => addOne(r.username)}>
                                  {adding === r.username ? "Adding…" : "+ Add to members"}
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {shown.length > FIRST && (
                  <button className="btn btn-sm" style={{ marginTop: 10 }} onClick={() => setShowAll(v => !v)}>
                    {showAll ? `Show the first ${FIRST}` : `Show all ${shown.length}`}
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {trend.length > 0 && (
        <div className="panel">
          <div className="panel-title">Month by month</div>
          <div style={{ fontSize: 12, color: "#888", marginBottom: 10 }}>
            {monthRange && !range.outside ? "This grant's months." : "The last 12 months."} Click a month to see its top editors.
          </div>
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead>
                <tr>
                  <th>Month</th>
                  {LEVELS.map(l => <th key={l.id}>{l.label}</th>)}
                  <th>Active (5+)</th><th>Edits</th><th>New {info.unit}</th><th>New accounts</th>
                </tr>
              </thead>
              <tbody>
                {[...trend].reverse().map(r => (
                  <tr key={r.month} onClick={() => setMonth(r.month)} style={{ cursor: "pointer", background: r.month === month ? "#eef6f1" : undefined }}>
                    <td style={{ fontWeight: r.month === month ? 600 : 400 }}>{monthLabel(r.month)}</td>
                    {LEVELS.map(l => <td key={l.id}>{n(r.levels[l.id])}</td>)}
                    <td><b>{n(r.active)}</b></td>
                    <td>{n(r.edits)}</td>
                    <td>{n(r.newPages)}</td>
                    <td>{n(r.newAccounts)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
