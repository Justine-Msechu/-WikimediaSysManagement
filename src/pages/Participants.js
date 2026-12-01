import React, { useState, useEffect, useRef } from "react";
import { listenParticipants, addParticipant, updateParticipant, deleteParticipant, batchAddParticipants } from "../services/participantService";
import { addAudit, AUDIT_ACTIONS } from "../services/auditService";
import { fetchEventParticipants, parseODCSV, dashboardSlugFor, fetchDashboardEvent } from "../utils/wikiImport";
import { listenSettings } from "../services/settingsService";
import { certificateFooterHtml, certificateArtHtml, certificateIconRowHtml, CERT_FOOTER_CSS, CERT_ART_CSS } from "../utils/contributorPrint";
import { certificateArt } from "../utils/certificateArt";
import { listenPrograms } from "../services/programService";
import { getForms, getAllRegistrations, listenForms } from "../services/registrationService";
import { participantsForGrant } from "../utils/grantScope";
import logo from "../assets/logo.png";
import ParticipantPeople from "../components/ParticipantPeople";

const GENDERS  = ["Female", "Male", "Non-binary", "Prefer not to say"];
const REGIONS  = ["Kilimanjaro", "Arusha", "Dar es Salaam", "Mwanza", "Dodoma", "Other"];

function esc(s) { return String(s || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }

function emptyParticipant(programId = "") {
  return { name: "", wikimediaUsername: "", email: "", phone: "", gender: "", region: "", isNew: false, programId, notes: "" };
}

export default function Participants({ profile, grantId, firstGrantId = "" }) {
  const [participants, setParticipants] = useState([]);
  const [programs,   setPrograms]    = useState([]);
  const [programFilter, setProgramFilter] = useState("");
  const [showForm,  setShowForm]  = useState(false);
  const [editId,    setEditId]    = useState(null);
  const [form,      setForm]      = useState(emptyParticipant());
  const [search,    setSearch]    = useState("");
  const [toast,     setToast]     = useState("");
  const [showImport,setShowImport]= useState(false);
  const [importTab, setImportTab] = useState("wep");
  const [wepUrl,    setWepUrl]    = useState("");
  const [wepLoading,setWepLoading]= useState(false);
  const [wepPreview,setWepPreview]= useState(null);
  const [wikiStats, setWikiStats] = useState({});
  const [settings,      setSettings]      = useState(null);
  const [forms,         setForms]         = useState([]);
  const [allRegs,       setAllRegs]       = useState([]);
  const [expenseType,   setExpenseType]   = useState("Transport");
  const [view,          setView]          = useState("records");   // "records" | "people"
  const csvRef = useRef();
  const EXPENSE_TYPES = ["Transport", "Food & refreshments", "Stipend / allowance", "Venue hire", "Merchandise & prizes", "Other"];
  const canEdit = ["admin", "coordinator"].includes(profile?.role);

  useEffect(() => {
    const u1 = listenParticipants(setParticipants);
    const u2 = listenSettings(setSettings);
    const u3 = listenPrograms(setPrograms);
    const u4 = listenForms(setForms);
    // Load all registrations once — used to resolve participant → program
    getAllRegistrations().then(setAllRegs).catch(() => {});
    return () => { u1(); u2(); u3(); u4(); };
  }, []);

  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(""), 3000); };
  const setF = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const openCreate = () => { setForm(emptyParticipant(programFilter)); setEditId(null); setShowForm(true); };
  const openEdit   = (p) => { setForm({ name: p.name || "", wikimediaUsername: p.wikimediaUsername || "", email: p.email || "", phone: p.phone || "", gender: p.gender || "", region: p.region || "", isNew: p.isNew || false, programId: p.programId || "", notes: p.notes || "" }); setEditId(p.id); setShowForm(true); };

  const save = async () => {
    if (!form.name.trim()) { alert("Name is required."); return; }
    if (!editId) {
      const id = await addParticipant({ ...form, grantId: grantId || "" });
      await addAudit(profile, AUDIT_ACTIONS.CREATE, "participants", { targetId: id, recordTitle: form.name });
      showToast("Participant added.");
    } else {
      await updateParticipant(editId, form);
      await addAudit(profile, AUDIT_ACTIONS.UPDATE, "participants", { targetId: editId, recordTitle: form.name });
      showToast("Participant updated.");
    }
    setShowForm(false);
  };

  const del = async (p) => {
    if (!window.confirm(`Remove ${p.name} from the registry?`)) return;
    await deleteParticipant(p.id);
    await addAudit(profile, AUDIT_ACTIONS.DELETE, "participants", { targetId: p.id, recordTitle: p.name });
    showToast("Participant removed.");
  };

  // WEP import
  const [wepResult,  setWepResult]  = useState(null);
  const [wepError,   setWepError]   = useState(null);
  const importFromWep = async () => {
    if (!wepUrl.trim()) { alert("Paste the EventDetails or Event page URL."); return; }
    setWepLoading(true); setWepError(null); setWepPreview(null); setWepResult(null);
    try {
      // The event's Outreach Dashboard course has the real participant list (no organisers).
      const slug = await dashboardSlugFor(wepUrl).catch(() => "");
      const result = slug
        ? { ...(await fetchDashboardEvent(slug)), wikitextFallback: false }
        : await fetchEventParticipants(wepUrl);
      setWepResult(result);
      setWepPreview(result.participants);
    } catch (err) {
      const msg = err.message || "";
      if (msg.startsWith("CROSS_ORIGIN_BLOCKED")) {
        setWepError("cross-origin");
      } else {
        setWepError(msg || "Failed to fetch.");
      }
    } finally {
      setWepLoading(false);
    }
  };

  const confirmWepImport = async () => {
    if (!wepPreview) return;
    const normalized = wepPreview.map(r => ({
      name:             r.displayName || r.name || r.username || "",
      wikimediaUsername:r.username    || r.wikimediaUsername  || "",
      email: "", phone: "", gender: "", region: "", isNew: !!r.isNewAccount, notes: "",
    }));
    const existingEmails = visibleParticipants.map(p => (p.email || "").toLowerCase()).filter(Boolean);
    const added = await batchAddParticipants(normalized, existingEmails);
    await addAudit(profile, AUDIT_ACTIONS.IMPORT, "participants", { details: `WEP import: ${added} new participants added` });
    showToast(`${added} participants imported.`);
    setWepPreview(null); setWepResult(null); setWepUrl(""); setShowImport(false);
  };

  // CSV import
  const handleCsvImport = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const text = await file.text();
    const records = parseODCSV(text);
    if (!records.length) { alert("No valid participants found in CSV."); return; }
    const existingEmails = visibleParticipants.map(p => (p.email || "").toLowerCase()).filter(Boolean);
    const added = await batchAddParticipants(records, existingEmails);
    await addAudit(profile, AUDIT_ACTIONS.IMPORT, "participants", { details: `CSV import: ${added} participants added` });
    showToast(`${added} participants imported from CSV.`);
    setShowImport(false);
    csvRef.current.value = "";
  };

  // CSV export
  const exportCSV = () => {
    const meta   = `# Wikimedia Community Kilimanjaro — Participants Export — ${new Date().toLocaleDateString("en-GB")}`;
    const header = "Name,Wikipedia username,Email,Phone,Gender,Region,New editor,Notes";
    const rows   = visibleParticipants.map(p => [p.name, p.wikimediaUsername, p.email, p.phone, p.gender, p.region, p.isNew ? "Yes" : "No", p.notes].map(v => `"${(v || "").replace(/"/g, '""')}"`).join(","));
    const csv    = [meta, header, ...rows].join("\n");
    const blob   = new Blob([csv], { type: "text/csv" });
    const url    = URL.createObjectURL(blob);
    const a      = document.createElement("a");
    a.href = url; a.download = "participants.csv"; a.click();
    URL.revokeObjectURL(url);
    addAudit(profile, AUDIT_ACTIONS.EXPORT, "participants", { details: `${visibleParticipants.length} participants exported` });
  };

  const fetchEditCount = async (username) => {
    if (!username) return;
    setWikiStats(s => ({ ...s, [username]: "loading" }));
    try {
      const url = `https://en.wikipedia.org/w/api.php?action=query&list=users&ususers=${encodeURIComponent(username)}&usprop=editcount&format=json&origin=*`;
      const res  = await fetch(url);
      const json = await res.json();
      const user = json?.query?.users?.[0];
      if (user && !user.missing && user.editcount != null) {
        setWikiStats(s => ({ ...s, [username]: user.editcount }));
        return user.editcount;
      } else {
        setWikiStats(s => ({ ...s, [username]: "not found" }));
      }
    } catch {
      setWikiStats(s => ({ ...s, [username]: "error" }));
    }
    return null;
  };

  const fetchAllEditCounts = async () => {
    const withUsername = visibleParticipants.filter(p => p.wikimediaUsername);
    if (!withUsername.length) { alert("No participants have a Wikipedia username."); return; }
    // Batch up to 50 at a time using the ususers multi-value API
    const BATCH = 50;
    for (let i = 0; i < withUsername.length; i += BATCH) {
      const batch = withUsername.slice(i, i + BATCH);
      const names = batch.map(p => p.wikimediaUsername).join("|");
      batch.forEach(p => setWikiStats(s => ({ ...s, [p.wikimediaUsername]: "loading" })));
      try {
        const url = `https://en.wikipedia.org/w/api.php?action=query&list=users&ususers=${encodeURIComponent(names)}&usprop=editcount&format=json&origin=*`;
        const res  = await fetch(url);
        const json = await res.json();
        const users = json?.query?.users || [];
        users.forEach(u => {
          if (!u.missing && u.editcount != null) {
            setWikiStats(s => ({ ...s, [u.name]: u.editcount }));
          } else {
            setWikiStats(s => ({ ...s, [u.name]: "not found" }));
          }
        });
      } catch {
        batch.forEach(p => setWikiStats(s => ({ ...s, [p.wikimediaUsername]: "error" })));
      }
    }
  };

  const printCertificate = (p) => {
    const orgName = settings?.org?.name || "Wikimedians of Kilimanjaro";
    const logoUrl = window.location.origin + logo;
    const art = certificateArt();
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
    <title>Certificate — ${esc(p.name)}</title>
    <style>
      @page { size: A4 landscape; margin: 0; }
      body { font-family: 'Segoe UI', Georgia, serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #fff; }
      .cert { width: 90%; max-width: 720px; text-align: center; border: 8px double #2d7a4f; padding: 48px 56px; }
      .logo { width: 72px; height: 72px; object-fit: contain; margin-bottom: 12px; }
      .org { font-size: 13px; color: #888; letter-spacing: 2px; text-transform: uppercase; margin-bottom: 8px; }
      h1 { font-size: 36px; font-weight: 300; color: #2d7a4f; margin: 0 0 24px; }
      .presented { font-size: 14px; color: #555; margin-bottom: 12px; }
      .name { font-size: 32px; font-weight: 700; color: #1c2b1e; border-bottom: 2px solid #4a9e6b; display: inline-block; padding-bottom: 6px; margin-bottom: 24px; }
      .body { font-size: 14px; color: #555; line-height: 1.8; margin-bottom: 32px; }
      ${CERT_FOOTER_CSS}
      ${CERT_ART_CSS}
      .no-print { position: fixed; top: 16px; right: 16px; }
      .no-print button { padding: 8px 20px; background: #2d7a4f; color: #fff; border: none; border-radius: 6px; cursor: pointer; font-size: 13px; }
      @media print { .no-print { display: none; } }
    </style></head><body>
    <div class="no-print"><button onclick="window.print()">Print / Save PDF</button></div>
    <div class="cert">
      ${certificateArtHtml(art)}
      <img src="${logoUrl}" class="logo" alt="logo" />
      <div class="org">${esc(orgName)}</div>
      <h1>Certificate of Participation</h1>
      <div class="presented">This is to certify that</div>
      <div class="name">${esc(p.name)}</div>
      <div class="body">
        has actively participated in Wikimedia community activities<br>
        organised by <strong>${esc(orgName)}</strong><br>
        and has contributed to the growth of free knowledge.
        ${p.wikimediaUsername ? `<br><br>Wikipedia username: <strong>${esc(p.wikimediaUsername)}</strong>` : ""}
      </div>
      ${certificateFooterHtml(settings?.certificate || {})}
      ${certificateIconRowHtml(art)}
    </div>
    </body></html>`;
    const w = window.open("", "_blank", "width=900,height=650");
    w.document.write(html);
    w.document.close();
  };

  const whatsappLink = (phone, name) => {
    if (!phone) return null;
    const digits = phone.replace(/\D/g, "");
    const msg = encodeURIComponent(`Hello ${name || ""},`);
    return `https://wa.me/${digits}?text=${msg}`;
  };

  const visiblePrograms = grantId ? programs.filter(p => p.grantId === grantId) : programs;

  // Scope participants to the active grant — direct grantId match first, fall back to programId chain
  // (also self-registered people from one of the grant's forms — participantsForGrant)
  const visibleParticipants = participantsForGrant(participants, programs, grantId, { forms, firstGrantId });

  // When a program is selected: pull directly from registrations of forms linked to that program
  // When "All programs": use the general participants registry
  const programFormIds = programFilter
    ? forms.filter(f => f.programId === programFilter).map(f => f.id)
    : [];

  const programRegistrations = programFilter
    ? allRegs.filter(r => programFormIds.includes(r.formId))
    : [];

  // What to display in the table
  const useRegistrations = programFilter && programFormIds.length > 0;

  const filtered = useRegistrations
    ? programRegistrations.filter(r =>
        !search || [r.name, r.wikimediaUsername, r.email].join(" ").toLowerCase().includes(search.toLowerCase())
      )
    : visibleParticipants.filter(p => {
        if (programFilter) {
          if ((p.programId || "") !== programFilter) return false;
        }
        if (search && ![p.name, p.wikimediaUsername, p.email, p.region].join(" ").toLowerCase().includes(search.toLowerCase())) return false;
        return true;
      });

  const assignProgram = async (p, newProgramId) => {
    await updateParticipant(p.id, { programId: newProgramId });
    showToast(`Program updated for ${p.name}.`);
  };

  const syncProgramsFromForms = async () => {
    let updated = 0;
    for (const p of visibleParticipants) {
      if (p.programId) continue;
      const reg = allRegs.find(r => r.formId === p.formId || (p.email && r.email && r.email.toLowerCase() === p.email.toLowerCase()));
      if (!reg) continue;
      const form_ = forms.find(f => f.id === reg.formId);
      if (!form_?.programId) continue;
      await updateParticipant(p.id, { programId: form_.programId });
      updated++;
    }
    showToast(updated > 0 ? `${updated} participants updated.` : "No participants needed updating.");
  };

  const printAttendance = () => {
    if (!programFilter) { alert("Please select a program from the dropdown first."); return; }
    const prog = programs.find(p => p.id === programFilter);
    const orgName = esc(settings?.org?.name || "Wikimedians of Kilimanjaro");
    const progName = esc(prog?.name || "");
    const logoUrl = window.location.origin + logo;
    // Get date from the linked registration form (programs don't store a date)
    const linkedForms = forms.filter(f => f.programId === programFilter);
    const eventDate = linkedForms.map(f => f.date).filter(Boolean).join(", ");
    // Use registrations directly if available; fall back to filtered participants
    const printRows = useRegistrations ? programRegistrations : filtered;
    const MIN_ROWS = Math.max(30, printRows.length);
    const rows = [...printRows];
    while (rows.length < MIN_ROWS) rows.push(null);
    const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Participants List — ${progName}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#1c2b1e;padding:28px 32px}
.no-print{margin-bottom:16px}
.btn{padding:8px 22px;border:none;border-radius:5px;cursor:pointer;font-size:13px;font-weight:700;background:#2d7a4f;color:#fff}
.top{display:flex;align-items:flex-start;gap:16px;margin-bottom:14px}
.top img{width:64px;height:64px;object-fit:contain;flex-shrink:0}
table.meta{border-collapse:collapse;font-size:12px;width:100%}
table.meta td{padding:3px 10px;border:1px solid #bbb;vertical-align:top}
table.meta td.label{font-weight:700;background:#f0f0ee;width:140px;white-space:nowrap}
table.meta td.val{background:#fff}
table.meta .total-row td{background:#1c2b1e;color:#fff;font-weight:700;text-align:right}
table.att{width:100%;border-collapse:collapse;margin-top:14px}
table.att th{background:#1c2b1e;color:#fff;padding:7px 10px;text-align:left;font-size:11px;font-weight:700;letter-spacing:.4px;border:1px solid #1c2b1e}
table.att th.c{text-align:center;width:36px}
table.att th.v{width:120px;text-align:right}
table.att th.s{width:150px}
table.att td{border:1px solid #bbb;padding:5px 10px;height:30px;font-size:12px}
table.att td.c{text-align:center;background:#f5f5f3;color:#555;font-weight:700;border:1px solid #bbb}
table.att td.v{text-align:right}
table.att tr:nth-child(even) td{background:#fafaf8}
table.att tr:nth-child(even) td.c{background:#ededeb}
.footer{margin-top:40px;display:flex;gap:80px}
.sig-block{display:flex;flex-direction:column;gap:4px}
.sig-block .label{font-weight:700;font-size:12px}
.sig-block .line{border-bottom:1px solid #444;width:220px;margin-top:22px}
@media print{.no-print{display:none!important}body{padding:14px 18px}}
</style></head><body>
<div class="no-print"><button class="btn" onclick="window.print()">&#128424; Print / Save PDF</button></div>
<div class="top">
  <img src="${logoUrl}" alt="logo"/>
  <table class="meta">
    <tr><td class="label">User Group</td><td class="val">${orgName}</td></tr>
    <tr><td class="label">Event</td><td class="val">${progName}</td></tr>
    <tr><td class="label">Date</td><td class="val">${esc(eventDate)}&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</td><td class="label" style="width:80px">Currency</td><td class="val" style="width:60px">TZS</td></tr>
    <tr><td class="label">Type of expense</td><td class="val" colspan="3">${esc(expenseType)}</td></tr>
    <tr class="total-row"><td colspan="2"></td><td style="width:80px">Total</td><td style="width:60px"></td></tr>
  </table>
</div>
<table class="att">
  <thead>
    <tr>
      <th class="c">#</th>
      <th>Full Name</th>
      <th class="v">Value (TZS)</th>
      <th class="s">Signature</th>
    </tr>
  </thead>
  <tbody>
    ${rows.map((p, i) => `<tr>
      <td class="c">${i + 1}</td>
      <td>${p ? esc(p.name) : ""}</td>
      <td class="v"></td>
      <td class="s"></td>
    </tr>`).join("")}
  </tbody>
</table>
<div class="footer">
  <div class="sig-block"><span class="label">Organiser</span><div class="line"></div></div>
  <div class="sig-block"><span class="label">Signature</span><div class="line"></div></div>
</div>
</body></html>`;
    const w = window.open("", "_blank", "width=900,height=700");
    w.document.write(html);
    w.document.close();
  };

  return (
    <div>
      {toast && <div style={{ position: "fixed", bottom: 24, right: 24, background: "#2d7a4f", color: "#fff", padding: "10px 18px", borderRadius: 8, fontSize: 13, fontWeight: 500, zIndex: 9999 }}>✓ {toast}</div>}
      <div className="page-title">Participants registry</div>
      <div className="tab-bar" style={{ marginBottom: 12 }}>
        <button className={`tab-btn ${view === "records" ? "active" : ""}`} onClick={() => setView("records")}>Records</button>
        <button className={`tab-btn ${view === "people" ? "active" : ""}`} onClick={() => setView("people")}
          title="One row per person — the same Wikipedia username counts once, however it was typed">People &amp; returning</button>
      </div>

      <div style={{ display: "flex", gap: 10, marginBottom: 16, flexWrap: "wrap", alignItems: "center" }}>
        <select value={programFilter} onChange={e => setProgramFilter(e.target.value)} style={{ fontSize: 13, minWidth: 180 }}>
          <option value="">All programs</option>
          {visiblePrograms.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search participants…" style={{ flex: 1, minWidth: 160, fontSize: 13 }} />
        <span style={{ fontSize: 12, color: "#888" }}>{filtered.length} / {visibleParticipants.length}</span>
        <button className="btn btn-sm" onClick={fetchAllEditCounts}>Fetch edit counts</button>
        {canEdit && <>
          {programFilter && <>
            <select value={expenseType} onChange={e => setExpenseType(e.target.value)} style={{ fontSize: 12 }}>
              {EXPENSE_TYPES.map(t => <option key={t}>{t}</option>)}
            </select>
            <button className="btn btn-sm btn-primary" onClick={printAttendance}>🖨 Participants list</button>
          </>}
          <button className="btn btn-sm" title="Fix participants who registered via form but have no program assigned" onClick={syncProgramsFromForms}>Sync programs</button>
          <button className="btn" onClick={() => setShowImport(s => !s)}>Import</button>
          <button className="btn" onClick={exportCSV}>Export CSV</button>
          <button className="btn btn-primary" onClick={openCreate}>+ Add participant</button>
        </>}
      </div>

      {/* Metrics suggestion panel — shown after edit counts are fetched */}
      {Object.keys(wikiStats).length > 0 && (() => {
        const fetched      = Object.entries(wikiStats).filter(([, v]) => typeof v === "number");
        const totalEditors = fetched.length;
        const newEditors   = visibleParticipants.filter(p => p.isNew && p.wikimediaUsername && typeof wikiStats[p.wikimediaUsername] === "number").length;
        const totalEdits   = fetched.reduce((s, [, v]) => s + v, 0);
        return (
          <div className="panel" style={{ marginBottom: 16, background: "#f0f8f3", border: "1px solid #b7e0c8" }}>
            <div className="panel-title" style={{ color: "#2d7a4f", marginBottom: 8 }}>Wikimedia API results</div>
            <div style={{ display: "flex", gap: 24, flexWrap: "wrap", fontSize: 13 }}>
              <div><span style={{ color: "#888" }}>Participants with username:</span> <strong>{fetched.length + Object.entries(wikiStats).filter(([,v]) => v === "not found").length}</strong></div>
              <div><span style={{ color: "#888" }}>Active editors (have edits):</span> <strong style={{ color: "#2d7a4f" }}>{totalEditors}</strong></div>
              <div><span style={{ color: "#888" }}>New editors (marked as new):</span> <strong style={{ color: "#2563eb" }}>{newEditors}</strong></div>
              <div><span style={{ color: "#888" }}>Total Wikipedia edits:</span> <strong>{totalEdits.toLocaleString()}</strong></div>
            </div>
            <div style={{ fontSize: 12, color: "#555", marginTop: 10 }}>
              Use these numbers to update your targets and results in the <strong>Metrics</strong> page.
              Total participants in registry: <strong>{visibleParticipants.length}</strong>.
            </div>
          </div>
        );
      })()}

      {showImport && (
        <div className="panel" style={{ border: "2px solid #4a9e6b", marginBottom: 20 }}>
          <div className="panel-title">Import participants</div>
          <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
            {["wep", "csv"].map(t => <button key={t} className={`btn ${importTab === t ? "btn-primary" : ""}`} onClick={() => setImportTab(t)}>{t === "wep" ? "Wikipedia Event Platform" : "Outreach Dashboard CSV"}</button>)}
          </div>
          {importTab === "wep" ? (
            <div>
              <div className="field">
                <label>EventDetails URL (recommended) or Event page URL</label>
                <input value={wepUrl} onChange={e => setWepUrl(e.target.value)} placeholder="https://sw.wikipedia.org/wiki/Maalum:EventDetails/2936" />
                <div style={{ fontSize: 11, color: "#888", marginTop: 4 }}>
                  On your event page, click <strong>"Maelezo ya tukio"</strong> in the sidebar to get the EventDetails URL.
                </div>
              </div>
              <button className="btn btn-primary" onClick={importFromWep} disabled={wepLoading}>{wepLoading ? "Fetching…" : "Fetch participants"}</button>
              {wepError === "cross-origin" && (
                <div style={{ marginTop: 12, background: "#fff3cd", border: "1px solid #f0c060", borderRadius: 8, padding: "12px 16px", fontSize: 13 }}>
                  <strong style={{ color: "#856404" }}>Wikipedia blocks direct browser access to participant lists.</strong>
                  <div style={{ color: "#856404", marginTop: 6, lineHeight: 1.6 }}>
                    This is a Wikipedia security restriction — it cannot be bypassed from a web app.<br />
                    <strong>Use the Outreach Dashboard CSV instead:</strong>
                    <ol style={{ margin: "6px 0 0 16px", padding: 0 }}>
                      <li>Open your OD program page</li>
                      <li>Scroll to the <strong>Editors</strong> table</li>
                      <li>Click <strong>Download CSV</strong></li>
                      <li>Switch to the <strong>Outreach Dashboard CSV</strong> tab above and upload the file</li>
                    </ol>
                  </div>
                </div>
              )}
              {wepError && wepError !== "cross-origin" && (
                <div style={{ marginTop: 10, color: "#c0392b", fontSize: 13, background: "#fdf0ee", padding: "8px 12px", borderRadius: 6 }}>{wepError}</div>
              )}
              {wepPreview && (
                <div style={{ marginTop: 12 }}>
                  {wepResult && !wepResult.wikitextFallback ? (
                    <div style={{ background: "#e8f5ec", border: "1px solid #b7e0c8", borderRadius: 6, padding: "5px 10px", fontSize: 12, color: "#2d7a4f", marginBottom: 8 }}>
                      {wepResult.source === "dashboard"
                        ? <>✓ From the Outreach Dashboard course <a href={wepResult.url} target="_blank" rel="noreferrer">{wepResult.title}</a> — participants only{wepResult.organisers?.length ? ` (organisers left out: ${wepResult.organisers.join(", ")})` : ""}</>
                        : "✓ Campaign Events API — actual registered participants"}
                    </div>
                  ) : (
                    <div style={{ background: "#fff8e8", border: "1px solid #f0c060", borderRadius: 6, padding: "5px 10px", fontSize: 12, color: "#92600a", marginBottom: 8 }}>
                      ⚠ No Outreach Dashboard course with this event's name — these are the names linked on the event page (often only the organisers). Paste the event's Outreach Dashboard link for the real list.
                    </div>
                  )}
                  <div style={{ fontSize: 13, marginBottom: 8 }}><strong>{wepPreview.length}</strong> participants found. Click confirm to add new ones.</div>
                  <div style={{ maxHeight: 160, overflowY: "auto", background: "#f5f4f0", borderRadius: 6, padding: 10, fontSize: 12 }}>
                    {wepPreview.slice(0, 20).map((r, i) => <div key={i}>{r.displayName || r.name}{r.username ? ` (@${r.username})` : r.wikimediaUsername ? ` (@${r.wikimediaUsername})` : ""}</div>)}
                    {wepPreview.length > 20 && <div style={{ color: "#888" }}>…and {wepPreview.length - 20} more</div>}
                  </div>
                  <div className="btn-row">
                    <button className="btn btn-primary" onClick={confirmWepImport}>Confirm import</button>
                    <button className="btn" onClick={() => { setWepPreview(null); setWepResult(null); }}>Cancel</button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div>
              <div style={{ fontSize: 12, color: "#888", marginBottom: 8 }}>Upload the CSV exported from Outreach Dashboard. Columns: username, realname, email.</div>
              <input ref={csvRef} type="file" accept=".csv" onChange={handleCsvImport} />
            </div>
          )}
        </div>
      )}

      {showForm && (
        <div className="panel" style={{ border: "2px solid #4a9e6b", marginBottom: 20 }}>
          <div className="panel-title">{editId ? "Edit participant" : "Add participant"}</div>
          <div className="form-grid">
            <div className="field"><label>Full name <span className="req">★</span></label><input value={form.name} onChange={e => setF("name", e.target.value)} placeholder="Jane Doe" /></div>
            <div className="field"><label>Wikipedia username</label><input value={form.wikimediaUsername} onChange={e => { const val = e.target.value; setForm(f => ({ ...f, wikimediaUsername: val })); }} placeholder="Jane Doe" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} /></div>
            <div className="field"><label>Email</label><input type="email" value={form.email} onChange={e => setF("email", e.target.value)} placeholder="jane@example.com" /></div>
            <div className="field"><label>Phone</label><input value={form.phone} onChange={e => setF("phone", e.target.value)} placeholder="+255 …" /></div>
            <div className="field"><label>Gender</label>
              <select value={form.gender} onChange={e => setF("gender", e.target.value)}>
                <option value="">(Not specified)</option>
                {GENDERS.map(g => <option key={g}>{g}</option>)}
              </select>
            </div>
            <div className="field"><label>Region</label>
              <select value={form.region} onChange={e => setF("region", e.target.value)}>
                <option value="">(Not specified)</option>
                {REGIONS.map(r => <option key={r}>{r}</option>)}
              </select>
            </div>
          </div>
          <div className="field"><label>Program</label>
            <select value={form.programId || ""} onChange={e => setF("programId", e.target.value)}>
              <option value="">(None / unassigned)</option>
              {visiblePrograms.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
            <input type="checkbox" id="isnew" checked={form.isNew} onChange={e => setF("isNew", e.target.checked)} />
            <label htmlFor="isnew" style={{ fontSize: 13 }}>New editor (first Wikipedia contribution)</label>
          </div>
          <div className="field"><label>Notes</label><textarea rows={2} value={form.notes} onChange={e => setF("notes", e.target.value)} placeholder="Optional notes…" /></div>
          <div className="btn-row">
            <button className="btn btn-primary" onClick={save}>Save</button>
            <button className="btn" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </div>
      )}


      {view === "people" ? (
        <ParticipantPeople participants={visibleParticipants} programs={programs} forms={forms} search={search}
          canEdit={canEdit} profile={profile} showToast={showToast} />
      ) : (
      <div className="panel" style={{ padding: 0 }}>
        {filtered.length === 0
          ? <div className="empty">
              {useRegistrations
                ? `No registrations found for this program. Make sure registration forms are linked to this program and participants have registered.`
                : visibleParticipants.length === 0
                  ? "No participants yet. Add manually or share the registration form."
                  : "No participants match your search."}
            </div>
          : (
          <div style={{ overflowX: "auto" }}>
            {useRegistrations
              /* ── Program view: rows come from registrations collection ── */
              ? (
              <table>
                <thead><tr><th>Name</th><th>Wikipedia username</th><th>Email</th><th>Phone</th><th>New editor</th><th>Attendance</th><th>Actions</th></tr></thead>
                <tbody>
                  {filtered.map((r, i) => (
                    <tr key={r.id || i}>
                      <td style={{ fontWeight: 500 }}>{r.name}</td>
                      <td>
                        {r.wikimediaUsername
                          ? <a href={`https://en.wikipedia.org/wiki/User:${encodeURIComponent(r.wikimediaUsername)}`} target="_blank" rel="noreferrer" style={{ color: "#4a9e6b" }}>{r.wikimediaUsername}</a>
                          : <span style={{ color: "#bbb", fontSize: 11 }}>—</span>}
                      </td>
                      <td style={{ fontSize: 12 }}>{r.email || ""}</td>
                      <td style={{ fontSize: 12 }}>{r.phone || ""}</td>
                      <td>{r.isNew ? <span className="badge badge-green">New</span> : ""}</td>
                      <td>
                        <span className={`badge ${r.attendance === "present" ? "badge-green" : r.attendance === "absent" ? "badge-red" : "badge-gray"}`} style={{ fontSize: 10 }}>
                          {r.attendance || "not marked"}
                        </span>
                      </td>
                      <td>
                        <button className="btn btn-sm" onClick={() => printCertificate(r)}>Cert</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              )
              /* ── All-programs view: rows come from participants collection ── */
              : (
              <table>
                <thead><tr><th>Name</th><th>Program</th><th>Wikipedia username</th><th>Edits</th><th>Email</th><th>Phone</th><th>Gender</th><th>New editor</th><th>Actions</th></tr></thead>
                <tbody>
                  {filtered.map(p => {
                    const stat = p.wikimediaUsername ? wikiStats[p.wikimediaUsername] : undefined;
                    const waLink = whatsappLink(p.phone, p.name);
                    return (
                      <tr key={p.id}>
                        <td style={{ fontWeight: 500 }}>{p.name}</td>
                        <td style={{ fontSize: 11 }}>
                          {canEdit ? (
                            <select value={p.programId || ""} onChange={e => assignProgram(p, e.target.value)}
                              style={{ fontSize: 11, maxWidth: 140, border: p.programId ? "1px solid #ccc" : "1.5px solid #f0c060", borderRadius: 4, background: p.programId ? "#fff" : "#fffdf0" }}>
                              <option value="">— assign —</option>
                              {visiblePrograms.map(pr => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
                            </select>
                          ) : (
                            <span style={{ color: "#888" }}>{programs.find(pr => pr.id === p.programId)?.name || ""}</span>
                          )}
                        </td>
                        <td>
                          {p.wikimediaUsername
                            ? <a href={`https://en.wikipedia.org/wiki/User:${encodeURIComponent(p.wikimediaUsername)}`} target="_blank" rel="noreferrer" style={{ color: "#4a9e6b" }}>{p.wikimediaUsername}</a>
                            : ""}
                        </td>
                        <td style={{ fontSize: 12, textAlign: "right", whiteSpace: "nowrap" }}>
                          {p.wikimediaUsername && (
                            stat === undefined
                              ? <button className="btn btn-sm" style={{ fontSize: 10, padding: "2px 6px" }} onClick={() => fetchEditCount(p.wikimediaUsername)}>Fetch</button>
                              : stat === "loading"
                                ? <span style={{ color: "#888" }}>…</span>
                                : typeof stat === "number"
                                  ? <span style={{ fontWeight: 600, color: stat > 0 ? "#2d7a4f" : "#888" }}>{stat.toLocaleString()}</span>
                                  : <span style={{ color: "#c0392b", fontSize: 11 }}>{stat}</span>
                          )}
                        </td>
                        <td style={{ fontSize: 12, color: "#555" }}>{p.email || ""}</td>
                        <td style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                          {p.phone || ""}
                          {waLink && <a href={waLink} target="_blank" rel="noreferrer" title="Open WhatsApp chat" style={{ marginLeft: 6, fontSize: 14, textDecoration: "none" }}>💬</a>}
                        </td>
                        <td style={{ fontSize: 12 }}>{p.gender || ""}</td>
                        <td>{p.isNew ? <span className="badge badge-green">New</span> : ""}</td>
                        <td>
                          <div style={{ display: "flex", gap: 6 }}>
                            <button className="btn btn-sm" onClick={() => printCertificate(p)}>Cert</button>
                            {canEdit && <>
                              <button className="btn btn-sm" onClick={() => openEdit(p)}>Edit</button>
                              <button className="btn btn-sm btn-danger" onClick={() => del(p)}>✕</button>
                            </>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              )}
          </div>
        )}
      </div>
      )}

    </div>
  );
}
