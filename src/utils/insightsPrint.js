// ── Printed community report (Insights → Print / PDF) ─────────────────────────
// A designed page for readers who aren't system or data people: big numbers
// with one plain sentence each, short titled sections, and only the words the
// report uses explained. Team-only findings (`internal`) are never printed.
// All text goes through esc() — event titles and names come from users.
import { esc } from "./contributorPrint";
import { monthText } from "./insights";
import { shiftMonth } from "./wikiContribs";

const fmt = (v) => Number(v || 0).toLocaleString("en-GB");

const T = {
  en: {
    report: "Community report", glance: "At a glance", happened: "What happened", words: "Words used in this report",
    printed: "Printed", sources: "Sources: Wikimedia Statistics (stats.wikimedia.org) for the whole of Swahili Wikipedia; our own event registrations and monthly contribution reports.",
    print: "Print / Save as PDF",
  },
  sw: {
    report: "Ripoti ya jamii", glance: "Kwa muhtasari", happened: "Kilichotokea", words: "Maneno yaliyotumika katika ripoti hii",
    printed: "Imechapishwa", sources: "Vyanzo: Takwimu za Wikimedia (stats.wikimedia.org) kwa Wikipedia ya Kiswahili yote; usajili wa matukio yetu na ripoti zetu za michango za kila mwezi.",
    print: "Chapisha / Hifadhi kama PDF",
  },
};

const WORDS = {
  regular: {
    en: ["Regular editor", "Someone who made 5 or more edits to Wikipedia articles in one month. This is how the Wikimedia Foundation counts active editors on every Wikipedia."],
    sw: ["Mhariri wa kawaida", "Mtu aliyefanya mahariri 5 au zaidi kwenye makala za Wikipedia ndani ya mwezi mmoja. Hivi ndivyo Wakfu wa Wikimedia unavyohesabu wahariri hai kwenye kila Wikipedia."],
  },
  edit: {
    en: ["Article edit", "Any change saved to a Wikipedia article: writing, correcting, adding sources or pictures."],
    sw: ["Hariri ya makala", "Badiliko lolote linalohifadhiwa kwenye makala ya Wikipedia: kuandika, kusahihisha, kuongeza vyanzo au picha."],
  },
  member: {
    en: ["Community member", "A volunteer on our community list. Members take part in our events and receive certificates at the end of the grant."],
    sw: ["Mwanajamii", "Mjitolea aliye kwenye orodha ya jamii yetu. Wanajamii hushiriki matukio yetu na hupokea vyeti mwishoni mwa ruzuku."],
  },
  active: {
    en: ["Active contributor", "Our own, higher level: a member who worked on 30 or more different articles in one month."],
    sw: ["Mchangiaji hai", "Kiwango chetu wenyewe, cha juu zaidi: mwanajamii aliyefanyia kazi makala 30 au zaidi tofauti ndani ya mwezi mmoja."],
  },
  newbie: {
    en: ["New to Wikipedia", "Said on the sign-up form that they had never edited Wikipedia before."],
    sw: ["Mpya kwenye Wikipedia", "Alisema kwenye fomu ya usajili kwamba hajawahi kuhariri Wikipedia kabla."],
  },
  still: {
    en: ["Still editing", "Made at least one edit in a month after their first event with us."],
    sw: ["Bado anahariri", "Alifanya angalau hariri moja katika mwezi baada ya tukio lake la kwanza nasi."],
  },
  link: {
    en: ["Link", "Two figures that tend to go up and down together. A link doesn't prove that one causes the other."],
    sw: ["Uhusiano", "Takwimu mbili zinazoelekea kupanda na kushuka pamoja. Uhusiano hauthibitishi kwamba moja husababisha nyingine."],
  },
};

// Big numbers for one month (facts from monthInsights()).
export function monthHighlights(f, month, lang = "en") {
  if (!f) return [];
  const sw = lang === "sw";
  const out = [];
  if (f.sNow) {
    out.push({ big: `${f.sNow.peoplePct}%`, text: sw
      ? `ya watu wanaohariri Wikipedia ya Kiswahili mara kwa mara ni wanajamii wetu (${f.sNow.activeMembers} kati ya ${fmt(f.sNow.active)})`
      : `of the people who edit Swahili Wikipedia regularly are from our community (${f.sNow.activeMembers} of ${fmt(f.sNow.active)})` });
    out.push({ big: `${f.sNow.editsPct}%`, text: sw ? "ya mahariri yote ya makala yalifanywa na wanajamii wetu" : "of all article edits were made by our members" });
  }
  if (f.people) {
    out.push({ big: fmt(f.people), text: sw
      ? `watu walishiriki matukio yetu ${f.events.length}; ${fmt(f.newPeople)} walikuwa wapya kwenye Wikipedia`
      : `people took part in our ${f.events.length} event${f.events.length === 1 ? "" : "s"}; ${fmt(f.newPeople)} were new to Wikipedia` });
  }
  if (f.news) {
    out.push({ big: fmt(f.news.articles), text: sw
      ? `makala zilifanyiwa kazi na wanajamii wetu; makala mpya ${fmt(f.news.created)} zilianzishwa`
      : `articles were worked on by our members; ${fmt(f.news.created)} new articles were started` });
    out.push({ big: fmt(f.news.active), text: sw
      ? "wanajamii walifikia kiwango cha mchangiaji hai (makala 30+ ndani ya mwezi)"
      : "members reached our active contributor level (30+ articles in the month)" });
  }
  if (f.row) {
    const d = f.prev ? f.row.active - f.prev.active : null;
    const prev = monthText(shiftMonth(month, -1), lang);
    const change = d === null ? "" : d === 0
      ? (sw ? ` (sawa na ${prev})` : ` (the same as ${prev})`)
      : sw ? ` (${d > 0 ? "ongezeko la" : "upungufu wa"} ${Math.abs(d)} ukilinganisha na ${prev})` : ` (${Math.abs(d)} ${d > 0 ? "more" : "fewer"} than ${prev})`;
    out.push({ big: fmt(f.row.active), text: sw
      ? `watu walihariri Wikipedia ya Kiswahili mara kwa mara${change}`
      : `people edited Swahili Wikipedia regularly${change}` });
  }
  return out.slice(0, 6);
}

// Big numbers for several months (data from the Insights page).
export function periodHighlights(data, lang = "en") {
  const sw = lang === "sw";
  const out = [];
  const latest = data.share[data.share.length - 1];
  if (data.share.length) {
    const avgP = Math.round(data.share.reduce((s, r) => s + r.peoplePct, 0) / data.share.length);
    const avgE = Math.round(data.share.reduce((s, r) => s + r.editsPct, 0) / data.share.length);
    out.push({ big: `${avgP}%`, text: sw ? "kwa wastani, ya wahariri wa kawaida wa Wikipedia ya Kiswahili walikuwa wanajamii wetu" : "of Swahili Wikipedia's regular editors were our members, on average" });
    out.push({ big: `${avgE}%`, text: sw ? "ya mahariri ya makala yalifanywa na wanajamii wetu, kwa wastani" : "of article edits were made by our members, on average" });
    if (latest) out.push({ big: `${latest.peoplePct}%`, text: sw ? `sehemu yetu mwezi ${monthText(latest.month, "sw")}` : `our share in ${monthText(latest.month)}` });
  }
  const st = Object.fromEntries((data.funnel?.steps || []).map(s => [s.id, s]));
  if (st.took?.count) {
    out.push({ big: fmt(st.took.count), text: sw ? "watu walishiriki matukio yetu" : "people took part in our events" });
    out.push({ big: fmt(st.edited.count), text: sw ? "walihariri Wikipedia katika mwezi wa tukio au uliofuata" : "edited Wikipedia in the month of their event or the next" });
    if (st.still.of) {
      out.push({ big: `${Math.round((st.still.count / st.still.of) * 100)}%`, text: sw
        ? `bado wanahariri miezi 3+ baadaye (${st.still.count} kati ya ${st.still.of})`
        : `are still editing 3+ months later (${st.still.count} of ${st.still.of})` });
    }
  }
  return out.slice(0, 6);
}

/**
 * The full printable page.
 * { lang, periodText, highlights, findings (with title), monthMode, org: { orgName, logoUrl } }
 */
export function insightsReportHtml({ lang = "en", periodText = "", highlights = [], findings = [], monthMode = true, org = {} }) {
  const t = T[lang] || T.en;
  const shown = findings.filter(f => !f.internal);
  const ids = new Set(shown.map(f => f.id));
  const words = ["regular", "edit", "member"];
  if (shown.some(f => /active contributor|mchangiaji hai/i.test(f[lang] || ""))) words.push("active");
  if (shown.some(f => /never edited|hawajawahi/i.test(f[lang] || "")) || highlights.some(h => /new to Wikipedia|wapya/.test(h.text))) words.push("newbie");
  if (!monthMode && (ids.has("funnel") || ids.has("gender"))) words.push("still");
  if ([...ids].some(id => id.startsWith("pattern-"))) words.push("link");
  const printed = new Date().toLocaleDateString(lang === "sw" ? "sw-TZ" : "en-GB", { day: "numeric", month: "long", year: "numeric" });
  const orgName = org.orgName || "Wikimedia Community Kilimanjaro";

  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
<title>${esc(t.report)}: ${esc(periodText)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: "Segoe UI", system-ui, -apple-system, sans-serif; color: #1f2a22; margin: 0; background: #f5f4f0; line-height: 1.55; }
  .page { max-width: 820px; margin: 24px auto; background: #fff; padding: 0 0 28px; border-radius: 10px; overflow: hidden; box-shadow: 0 1px 6px rgba(0,0,0,.08); }
  .head { background: #fff; color: #1c2b1e; padding: 22px 32px 18px; display: flex; align-items: center; gap: 20px; border-top: 8px solid #1c2b1e; border-bottom: 3px solid #4a9e6b; }
  .head img { height: 84px; width: auto; max-width: 120px; object-fit: contain; flex-shrink: 0; }
  .head .org { font-size: 13px; color: #44514a; letter-spacing: .02em; }
  .head h1 { font-size: 26px; margin: 2px 0 0; font-weight: 700; color: #1c2b1e; }
  .head .period { font-size: 16px; color: #2d7a4f; font-weight: 600; margin-top: 2px; }
  .body { padding: 8px 32px 0; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .08em; color: #2d7a4f; margin: 26px 0 12px; border-bottom: 2px solid #e3efe7; padding-bottom: 6px; }
  .cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
  .card { border: 1px solid #e3e6e0; border-left: 4px solid #4a9e6b; border-radius: 8px; padding: 12px 14px; break-inside: avoid; }
  .card .big { font-size: 30px; font-weight: 700; color: #2d7a4f; line-height: 1.1; }
  .card .txt { font-size: 13px; color: #44514a; margin-top: 4px; }
  .item { margin-bottom: 16px; break-inside: avoid; }
  .item h3 { font-size: 16px; margin: 0 0 4px; color: #1c2b1e; }
  .item p { margin: 0; font-size: 14.5px; color: #333; }
  dl { display: grid; grid-template-columns: 170px 1fr; gap: 6px 16px; margin: 0; font-size: 13px; }
  dt { font-weight: 600; color: #1c2b1e; } dd { margin: 0; color: #4b5563; }
  .foot { margin: 26px 32px 0; padding-top: 10px; border-top: 1px solid #e5e7eb; font-size: 11px; color: #6b7280; display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
  .bar { text-align: center; margin: 16px 0 0; }
  .bar button { background: #2d7a4f; color: #fff; border: 0; border-radius: 6px; padding: 10px 18px; font-size: 14px; cursor: pointer; }
  @media (max-width: 640px) { .cards { grid-template-columns: 1fr 1fr; } dl { grid-template-columns: 1fr; } .head, .body { padding-left: 18px; padding-right: 18px; } .head img { height: 64px; } .foot { margin: 20px 18px 0; } }
  @media print { body { background: #fff; } .page { margin: 0; box-shadow: none; border-radius: 0; max-width: none; } .bar { display: none; } }
</style></head><body>
<div class="bar"><button onclick="window.print()">${esc(t.print)}</button></div>
<div class="page">
  <div class="head">
    ${org.logoUrl ? `<img src="${esc(org.logoUrl)}" alt="">` : ""}
    <div><div class="org">${esc(orgName)}</div><h1>${esc(t.report)}</h1><div class="period">${esc(periodText)}</div></div>
  </div>
  <div class="body">
    ${highlights.length ? `<h2>${esc(t.glance)}</h2><div class="cards">${highlights.map(h => `<div class="card"><div class="big">${esc(h.big)}</div><div class="txt">${esc(h.text)}</div></div>`).join("")}</div>` : ""}
    ${shown.length ? `<h2>${esc(t.happened)}</h2>${shown.map(f => `<div class="item">${f.title ? `<h3>${esc(f.title[lang] || f.title.en)}</h3>` : ""}<p>${esc(f[lang])}</p></div>`).join("")}` : ""}
    <h2>${esc(t.words)}</h2>
    <dl>${words.map(w => `<dt>${esc(WORDS[w][lang][0])}</dt><dd>${esc(WORDS[w][lang][1])}</dd>`).join("")}</dl>
  </div>
  <div class="foot"><span>${esc(t.sources)}</span><span>${esc(t.printed)}: ${esc(printed)}</span></div>
</div>
</body></html>`;
}
