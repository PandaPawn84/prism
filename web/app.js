import { ALTERNATES, CATEGORIES, DIFFICULTIES, activeAlternates, checkAnswer, frequencyList, loadDossier, lookupPhrase, randomQuestions, server } from "./api.js";
import { fold, matchSentence, parseAnswer, safeAnswerHtml, sentences, tier, tokens } from "./text.js";

// ------------------------------------------------------------------ helpers

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false || kid === "") continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const ICONS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4zM5 17a3 3 0 0 1 3-3h11"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="0.8" fill="currentColor"/>',
  compass: '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5 5-2z"/>',
  sparkle: '<path d="M12 3.5l1.8 5 5 1.8-5 1.8-1.8 5-1.8-5-5-1.8 5-1.8 1.8-5zM18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8z"/>',
  bolt: '<path d="M13 3L5 13.5h6L10 21l8-10.5h-6L13 3z"/>',
  flame: '<path d="M12 21a6 6 0 0 0 6-6c0-3.5-2.5-5.5-3.5-8.5-1.5 1.5-2 3-2 4.5C11 9.5 10 8 10 5.5 7.5 7.5 6 10.5 6 15a6 6 0 0 0 6 6z"/>',
  layers: '<path d="M12 3.5l8.5 4.5-8.5 4.5L3.5 8 12 3.5zM3.5 12l8.5 4.5 8.5-4.5M3.5 16l8.5 4.5 8.5-4.5"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
};
const icon = (name, size = 16) =>
  h("span", {
    class: "icon",
    html: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`,
  });

function toast(text, kind = "") {
  const lead = kind === "celebrate" ? icon("sparkle", 16) : kind === "good" ? icon("check", 16) : kind === "bad" ? icon("x", 16) : null;
  const el = h("div", { class: "toast " + kind }, lead, h("span", {}, text));
  document.getElementById("toasts").append(el);
  setTimeout(() => el.classList.add("out"), 2600);
  setTimeout(() => el.remove(), 3000);
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;

// Each category keeps one hue everywhere it appears (chips, notebook sections, dots).
const CAT_HUE = { Literature: 262, History: 28, Science: 158, "Fine Arts": 330, Religion: 48, Mythology: 292, Philosophy: 210,
  "Social Science": 188, "Current Events": 4, Geography: 120, "Other Academic": 232, "Pop Culture": 350, Other: 230 };
const catStyle = (cat) => `--cat:${CAT_HUE[cat] ?? 230}`;
const catDot = (cat) => h("span", { class: "cat-dot", style: catStyle(cat) });

const dayKey = (t) => new Date(t * 1000).toDateString();
/** What the user did today, and how many days in a row they've written clues. */
function progress() {
  const today = dayKey(Date.now() / 1000);
  const todays = S.clues.filter((c) => dayKey(c.created) === today);
  const days = new Set(S.clues.map((c) => dayKey(c.created)));
  let streak = 0;
  const d = new Date();
  if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1); // today isn't over yet
  while (days.has(d.toDateString())) { streak++; d.setDate(d.getDate() - 1); }
  return { clues: todays.length, answers: new Set(todays.map((c) => answerKey(c.answer))).size, streak };
}
const answerKey = (answer) => [...parseAnswer("", answer).keys][0] || fold(answer);
// A day's page has three kinds of line per answer: clues, the indicator, and the obvious clue last.
const KIND_ORDER = { clue: 0, indicator: 1, obvious: 2 };
const kindOf = (c) => c.kind || "clue";
const sortClues = (list) => [...list].sort((a, b) => KIND_ORDER[kindOf(a)] - KIND_ORDER[kindOf(b)] || a.created - b.created);
const clueText = (c) => c.segments.map((s) => s.t).join("");
const FTP = /for (10|ten) points/i;

// ------------------------------------------------------------------ state

const S = {
  view: "study",
  clues: [],
  settings: {},
  lumen: {},
  filters: { diffs: [3, 4], cats: {}, alts: {} },
  kind: "tossup",
  speed: 200,
  queue: [],
  phase: "setup", // setup | loading | reading | answering | bonus | review
  q: null,
  read: null,
  bonus: null,
  review: null,
  explore: { scope: "Biology", list: null, error: "", filter: "", ctx: null },
  nbSearch: "",
  nbMode: "day",
};

let saveTimer = 0;
function persistUi() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    server.settings({ ui: { filters: S.filters, kind: S.kind, speed: S.speed, scope: S.explore.scope, nbMode: S.nbMode } }).catch(() => {});
  }, 500);
}

async function refreshState() {
  const st = await server.state();
  S.clues = st.clues;
  S.settings = st.settings;
  S.lumen = st.lumen;
  S.version = st.version;
}

// ------------------------------------------------------------------ dossier context
// A "ctx" is one answer under the microscope: every question on it, mined for common clues.

function makeCtx({ answerHtml = "", answerPlain = "", query = "", category = "", subcategory = "", alt = "", selfId = "" }) {
  const parsed = query ? parseAnswer("", query) : parseAnswer(answerHtml, answerPlain);
  // Math, Film, Economics…: a finer home than "Other Science". (Literature's genres don't count.)
  if (!(ALTERNATES[subcategory] || []).includes(alt)) alt = "";
  return {
    alt, parsed, answer: parsed.main, answerFull: parsed.full, answerHtml, answerPlain, query, category, subcategory, selfId,
    scope: "mine", scopeChosen: false, tab: "common", focus: null, dossier: null, loading: false, error: "", rank: undefined, self: -1,
  };
}

async function loadCtx(ctx) {
  ctx.loading = true;
  ctx.error = "";
  render();
  const opts = ctx.query ? { query: ctx.query } : { answerHtml: ctx.answerHtml, answerPlain: ctx.answerPlain };
  const run = () => loadDossier(opts, { diffs: ctx.scope === "mine" ? S.filters.diffs : null, category: ctx.category });
  try {
    let d = await run();
    if (ctx.scope === "mine" && S.filters.diffs.length && d.docs.length < 6 && !ctx.scopeChosen) {
      ctx.scope = "all"; // too little at your levels to judge: look everywhere
      d = await run();
    }
    if (!ctx.category && d.category) {
      ctx.category = d.category; // now we know which words are ordinary here
      d = await run();
    }
    ctx.dossier = d;
    if (!ctx.subcategory && d.subcategory) ctx.subcategory = d.subcategory;
    ctx.self = d.docs.findIndex((x) => x.id === ctx.selfId);
  } catch (e) {
    ctx.error = e.message;
  }
  ctx.loading = false;
  render();
  loadRank(ctx);
}

async function loadRank(ctx) {
  const scope = ctx.alt ? { subcategory: ctx.subcategory, alternateSubcategory: ctx.alt }
    : ctx.subcategory ? { subcategory: ctx.subcategory } : ctx.category ? { category: ctx.category } : null;
  if (!scope || ctx.rank !== undefined) return;
  try {
    const list = await frequencyList(scope, S.filters.diffs, 500);
    const i = list.findIndex((it) => {
      for (const k of parseAnswer("", it.answer).keys) if (ctx.parsed.keys.has(k) || ctx.parsed.altKeys.has(k)) return true;
      return false;
    });
    ctx.rank = i < 0 ? { out: true, of: list.length } : { n: i + 1, count: list[i].count };
  } catch {
    ctx.rank = null;
  }
  render();
}

const cluesFor = (ctx) => S.clues.filter((c) => ctx.parsed.keys.has(answerKey(c.answer)));
const totalOthers = (ctx) => (ctx.dossier ? ctx.dossier.docs.length - (ctx.self >= 0 ? 1 : 0) : 0);

// ------------------------------------------------------------------ sentences

const sentMeta = new WeakMap(); // element -> {ctx, text, source}

function sentText(ctx, text, selfDoc, m) {
  const el = h("span", { class: "sent-text" });
  m = m || (ctx.dossier ? matchSentence(text, ctx.dossier.mined, selfDoc) : { spans: [] });
  const total = Math.max(1, totalOthers(ctx));
  let at = 0;
  for (const sp of m.spans) {
    if (sp.s > at) el.append(text.slice(at, sp.s));
    const level = sp.st.topical ? 1 : sp.count >= Math.max(3, Math.ceil(total * 0.12)) ? 3 : sp.count >= 2 ? 2 : 1;
    el.append(
      h("mark", {
        class: "hit h" + level,
        title: `“${text.slice(sp.s, sp.e)}” is in ${plural(sp.count, "other question")}. Click to see them.`,
        onclick: (e) => {
          if (!getSelection().isCollapsed) return;
          e.stopPropagation();
          ctx.focus = sp.st;
          ctx.tab = "common";
          render();
          setTimeout(() => document.querySelector(".focus-card, .phrase.open")?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 0);
        },
      }, text.slice(sp.s, sp.e))
    );
    at = sp.e;
  }
  if (at < text.length) el.append(text.slice(at));
  return el;
}

function tierBadge(t, shared) {
  if (t === "common") return h("span", { class: "tier common", title: "Parts of this clue appear in many other questions on this answer" }, `Common · ${shared}`);
  if (t === "some") return h("span", { class: "tier some", title: "Parts of this clue appear in a few other questions" }, `Comes up · ${shared}`);
  if (t === "rare") return h("span", { class: "tier rare", title: "Nothing in this clue repeats in other questions on this answer" }, "Rare");
  return null;
}

/** One clue line with highlights and an Add button. Used everywhere a sentence appears. */
function sentRow(ctx, text, { selfDoc = -1, source = "", extra = null, cls = "", kind = "" } = {}) {
  kind = kind || (FTP.test(text) ? "obvious" : "clue");
  const m = ctx.dossier ? matchSentence(text, ctx.dossier.mined, selfDoc) : { spans: [], shared: 0 };
  const t = ctx.dossier ? tier(m.shared, totalOthers(ctx)) : "unknown";
  const body = sentText(ctx, text, selfDoc, m);
  const row = h("div", { class: `sent t-${t} ${cls}` },
    extra,
    h("div", { class: "sent-body" }, body),
    h("div", { class: "sent-side" },
      tierBadge(t, m.shared),
      h("button", { class: "btn mini add", title: kind === "obvious" ? "Use this as the obvious clue" : "Write this down as a clue",
        onclick: () => openComposer({ ctx, text, spans: m.spans, source, kind }) }, icon("plus", 14), kind === "obvious" ? "Obvious clue" : "Clue")
    )
  );
  sentMeta.set(body, { ctx, text, source });
  return { row, tier: t, shared: m.shared };
}

// ------------------------------------------------------------------ dossier panel

function exampleList(ctx, st, limit = 6) {
  const d = ctx.dossier;
  const rows = [];
  for (const [di, si] of st.where) {
    if (di === ctx.self) continue;
    const doc = d.docs[di];
    rows.push(
      h("div", { class: "example" },
        h("div", { class: "src" }, `${doc.set} · level ${doc.difficulty} · ${doc.kind}`),
        sentRow(ctx, doc.sents[si], { selfDoc: di, source: doc.set }).row
      )
    );
    if (rows.length >= limit) break;
  }
  const more = st.where.filter(([di]) => di !== ctx.self).length - rows.length;
  if (more > 0) rows.push(h("div", { class: "faint small" }, `and ${more} more`));
  return h("div", { class: "examples" }, rows);
}

const STAGE = { early: "Lead-in clue", middle: "Middle clue", late: "Giveaway" };

function dossierPanel(ctx) {
  const d = ctx.dossier;
  if (ctx.loading && !d) return h("div", { class: "panel-empty" }, h("div", { class: "spinner" }), "Reading every question on this answer…");
  if (ctx.error) return h("div", { class: "panel-empty" }, ctx.error, h("button", { class: "btn", onclick: () => loadCtx(ctx) }, "Try again"));
  if (!d) return null;

  const mine = cluesFor(ctx);
  const noted = (st) => mine.some((c) => fold(c.segments.map((s) => s.t).join("")).includes(fold(st.text)));
  const n = d.docs.length;
  const levels = S.filters.diffs.length ? "your levels" : "all levels";
  const head = h("div", { class: "dossier-head" },
    h("div", { class: "counts" },
      h("b", {}, plural(d.tossups, "tossup")), " and ", h("b", {}, plural(d.bonuses, "bonus part")),
      ctx.scope === "mine" && S.filters.diffs.length ? ` at ${levels}` : " at every level",
      d.truncated ? " (first 400)" : ""
    ),
    S.filters.diffs.length
      ? h("div", { class: "seg small" },
          h("button", { class: ctx.scope === "mine" ? "on" : "", onclick: () => setScope(ctx, "mine") }, "My levels"),
          h("button", { class: ctx.scope === "all" ? "on" : "", onclick: () => setScope(ctx, "all") }, "All levels"))
      : null
  );

  const tabs = h("div", { class: "tabs" },
    h("button", { class: ctx.tab === "common" ? "on" : "", onclick: () => { ctx.tab = "common"; render(); } }, "Common clues"),
    h("button", { class: ctx.tab === "giveaways" ? "on" : "", onclick: () => { ctx.tab = "giveaways"; render(); } }, "Giveaways"),
    h("button", { class: ctx.tab === "others" ? "on" : "", onclick: () => { ctx.tab = "others"; render(); } }, `All questions · ${n}`)
  );
  const inds = (d.mined.indicators || []).filter((it, _, all) => it.count >= 0.3 * all[0].count);
  const indRow = inds.length
    ? h("div", { class: "indicator-row" },
        h("span", { class: "faint small", title: "What questions call this answer before naming it" }, "Indicator"),
        inds.map((it) => h("button", { class: "chip sub", title: `“${it.text}” is used in ${it.count} of ${n} questions. Click to note it.`,
          onclick: () => openComposer({ ctx, kind: "indicator", text: it.text.replace(/^(this|these) /, "") }) }, it.text, h("b", {}, it.count))),
        mine.some((c) => kindOf(c) === "indicator") ? h("span", { class: "noted", title: "Already in your notebook" }, icon("check", 13)) : null)
    : null;

  let body;
  if (ctx.tab === "common") {
    const phrases = d.mined.phrases;
    const top = Math.max(1, ...phrases.map((p) => p.count));
    const focusOutside = ctx.focus && !phrases.includes(ctx.focus) ? ctx.focus : null;
    body = h("div", { class: "phrases" },
      focusOutside
        ? h("div", { class: "focus-card" },
            h("div", { class: "phrase-line" }, h("span", { class: "ptext" }, focusOutside.text || [...focusOutside.forms.keys()][0]),
              h("button", { class: "icon-btn", onclick: () => { ctx.focus = null; render(); } }, icon("x", 14))),
            exampleList(ctx, focusOutside))
        : null,
      n < 4 ? h("div", { class: "note" }, "There are too few questions on this answer to say which clues are common. It may not be worth much study time.") : null,
      !phrases.length && n >= 4 ? h("div", { class: "note" }, "No phrase repeats across these questions. Writers reach for different clues each time.") : null,
      phrases.map((st, pi) => {
        const open = ctx.focus === st;
        return [st.topical && !phrases[pi - 1]?.topical ? h("div", { class: "divider", title: "Everyday words of this field. They come up a lot but don't single out this answer." }, "General words") : null,
        h("div", { class: "phrase" + (open ? " open" : "") + (st.topical ? " topical" : "") },
          h("button", { class: "phrase-line", onclick: () => { ctx.focus = open ? null : st; render(); } },
            h("span", { class: "bar", style: `width:${Math.max(6, (st.count / top) * 100)}%` }),
            h("span", { class: "ptext" }, st.text),
            noted(st) ? h("span", { class: "noted", title: "Already in your notebook" }, icon("check", 13)) : null,
            st.stage ? h("span", { class: "stage " + st.stage }, STAGE[st.stage]) : null,
            h("span", { class: "pcount", title: `In ${st.count} of ${n} questions` }, st.count)
          ),
          open ? exampleList(ctx, st) : null
        )];
      })
    );
  } else if (ctx.tab === "giveaways") {
    const seen = new Set();
    body = h("div", { class: "docs" },
      h("div", { class: "note" }, "How questions on this answer end. Pick one to reword as your obvious clue."),
      d.docs.map((doc, di) => {
        const last = doc.sents[doc.sents.length - 1];
        if (doc.kind !== "tossup" || !last || seen.has(fold(last))) return null;
        seen.add(fold(last));
        return h("div", { class: "doc" },
          h("div", { class: "src" }, `${doc.set} · level ${doc.difficulty}`),
          sentRow(ctx, last, { selfDoc: di, source: doc.set, kind: "obvious" }).row);
      })
    );
  } else {
    body = h("div", { class: "docs" },
      d.docs.map((doc, di) =>
        di === ctx.self ? null :
        h("div", { class: "doc" },
          h("div", { class: "src" }, `${doc.set} · level ${doc.difficulty} · ${doc.kind}`),
          doc.sents.map((s) => sentRow(ctx, s, { selfDoc: di, source: doc.set }).row)
        )
      )
    );
  }
  return h("div", { class: "dossier" + (ctx.loading ? " busy" : "") }, head, indRow, tabs, h("div", { class: "dossier-body", "data-scroll": "dossier" }, body));
}

function setScope(ctx, scope) {
  ctx.scope = scope;
  ctx.scopeChosen = true;
  ctx.focus = null;
  loadCtx(ctx);
}

function rankLine(ctx) {
  const r = ctx.rank;
  const where = ctx.alt || ctx.subcategory || ctx.category;
  if (!r || !where) return null;
  if (r.out) return h("span", { class: "rank low" }, `Not in the top ${r.of} ${where} answers`);
  const cls = r.n <= 50 ? "high" : r.n <= 200 ? "mid" : "low";
  return h("span", { class: "rank " + cls, title: `Asked ${r.count} times at your levels` }, `#${r.n} most-asked in ${where}`);
}

function myClues(ctx) {
  const mine = cluesFor(ctx);
  if (!mine.length) return null;
  return h("div", { class: "card mine" },
    h("div", { class: "label" }, `Your clues for ${ctx.answer}`),
    h("ul", { class: "bullets" }, sortClues(mine).map((c) => clueItem(c, ctx)))
  );
}

// ------------------------------------------------------------------ clue bullets + composer

function lumenDot(c) {
  const st = c.lumen?.state;
  if (st === "synced") return h("span", { class: "ldot ok", title: "This card is in Lumen" }, icon("check", 12));
  if (st === "pending") return h("span", { class: "ldot wait", title: "Waiting to be added to Lumen" }, icon("clock", 12));
  if (st === "gone") return h("span", { class: "ldot", title: "You deleted this card in Lumen" }, "–");
  if (st === "error") return h("span", { class: "ldot bad", title: "Lumen couldn't make this card: " + (c.lumen.error || "") }, "!");
  return null;
}

function clueItem(c, ctx = null) {
  const kind = kindOf(c);
  const body = c.segments.map((s) => (s.b ? h("b", {}, s.t) : s.t));
  return h("li", { class: "k-" + kind + (S.justSaved === c.id ? " fresh" : "") },
    h("span", { class: "clue-text" },
      kind === "obvious" ? [h("span", { class: "kind" }, "Obvious Clue: "), body]
        : kind === "indicator" ? [h("span", { class: "kind" }, "Indicator is generally "), "“", body, "”"] : body),
    lumenDot(c),
    h("span", { class: "li-actions" },
      h("button", { class: "icon-btn", title: "Edit", onclick: () => openComposer({ ctx, clue: c }) }, icon("pencil", 14)),
      h("button", { class: "icon-btn", title: "Delete", onclick: () => removeClue(c) }, icon("trash", 14))
    )
  );
}

async function removeClue(c) {
  const inLumen = Object.keys(c.lumen?.sent || {}).length + Object.keys(c.lumen?.adopt || {}).length > 0;
  if (!confirm(inLumen ? "Delete this clue? Its card in Lumen is deleted too, along with its review history." : "Delete this clue?")) return;
  try {
    await server.deleteClue(c.id);
    S.clues = S.clues.filter((x) => x.id !== c.id);
    render();
    pollSoon();
  } catch (e) {
    toast(e.message, "bad");
  }
}

function readSegments(root) {
  const out = [];
  const walk = (node, bold) => {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) out.push({ t: c.nodeValue.replace(/ /g, " "), b: bold });
      else if (c.nodeType === 1) {
        let b = bold || c.tagName === "B" || c.tagName === "STRONG";
        const fw = c.style?.fontWeight;
        if (fw === "bold" || +fw >= 600) b = true;
        if (fw === "normal" || (fw && +fw < 600)) b = false;
        if (["BR", "DIV", "P"].includes(c.tagName)) out.push({ t: " ", b: false });
        walk(c, b);
      }
    }
  };
  walk(root, false);
  return out;
}

// Where the last press happened, so a sheet grows out of the control that opened it.
let lastPress = null;
document.addEventListener("pointerdown", (e) => { lastPress = { x: e.clientX, y: e.clientY }; }, true);

function closeOverlay() {
  const back = document.querySelector("#overlays .backdrop:not(.closing)");
  if (!back) return;
  // leave the way it came: shrink back toward its origin, then go
  back.classList.add("closing");
  setTimeout(() => back.remove(), 180);
}

function overlay(content, cls = "") {
  const prev = document.querySelector("#overlays .backdrop:not(.closing)");
  const modal = h("div", { class: "modal " + cls, role: "dialog", "aria-modal": "true" }, content);
  const back = h("div", { class: "backdrop", onmousedown: (e) => { if (e.target === back) closeOverlay(); } }, modal);
  if (prev) { back.style.animation = "none"; modal.style.animation = "none"; } // a re-render in place, not a new sheet
  document.getElementById("overlays").replaceChildren(back);
  if (lastPress && !prev) {
    const r = modal.getBoundingClientRect();
    modal.style.transformOrigin = `${Math.round(lastPress.x - r.left)}px ${Math.round(lastPress.y - r.top)}px`;
  }
  return back;
}

/** The clue editor: text with the parts worth memorising in bold. */
function openComposer({ ctx = null, text = "", spans = [], source = "", clue = null, boldRange = null, kind = "" }) {
  hidePop();
  let k = clue ? kindOf(clue) : kind || (FTP.test(text) ? "obvious" : "clue");
  let segs;
  if (clue) segs = clue.segments;
  else {
    // start from the sentence, with the phrases that recur already bold
    const clean = (s) => s.replace(/\s*\(\*\)\s*/g, " ");
    let ranges = boldRange ? [boldRange] : k === "indicator" ? [] : spans.filter((s) => s.count >= 2 && !s.st.topical).map((s) => [s.s, s.e]);
    // Notes are written with the answer as the unspoken subject, so drop
    // "For 10 points, name these cells that…" and a leading "These cells…".
    let cut = 0;
    const ftp = k === "obvious" && text.match(/^.*?for (10|ten) points,?\s*((name|identify|give|what (is|are)|who (is|was))\s+)?((this|these|what|which)\s+)?/i);
    if (ftp) cut = ftp[0].length;
    else if (k !== "indicator") {
      const toks = tokens(text);
      const filler = ctx?.dossier?.mined.filler || new Set();
      if (toks.length > 2 && (toks[0].k === "this" || toks[0].k === "these")) {
        let i = 1;
        while (i < 4 && i < toks.length - 1 && filler.has(toks[i].k) && !/['’]s$/.test(toks[i].w)) i++;
        if (i > 1) cut = toks[i].s;
      }
    }
    if (cut) {
      text = text.slice(cut);
      text = text[0].toUpperCase() + text.slice(1);
      ranges = ranges.filter(([s]) => s >= cut).map(([s, e]) => [s - cut, e - cut]);
    }
    segs = [];
    let at = 0;
    for (const [s, e] of ranges) {
      if (s > at) segs.push({ t: clean(text.slice(at, s)), b: false });
      segs.push({ t: clean(text.slice(s, e)), b: true });
      at = e;
    }
    if (at < text.length) segs.push({ t: clean(text.slice(at)), b: false });
  }
  const editor = h("div", { class: "editor", contenteditable: "true", spellcheck: "true" }, segs.map((s) => (s.b ? h("b", {}, s.t) : s.t)));
  // Heading as you'd write it: "red blood cells (erythrocytes)". Reuse yours if this answer has one.
  let heading = ctx?.answer || "";
  const alt = ctx?.parsed.alts.find((a) => a.split(" ").length <= 3 && fold(a) !== fold(heading));
  if (alt) heading += ` (${alt})`;
  if (ctx && cluesFor(ctx).length) heading = cluesFor(ctx)[0].answer;
  const answer = h("input", { class: "input answer-input", value: clue ? clue.answer : heading, placeholder: "Answer" });
  const KINDS = [["clue", "Clue"], ["obvious", "Obvious clue"], ["indicator", "Indicator"]];
  const kindSeg = h("div", { class: "seg" }, KINDS.map(([v, name]) =>
    h("button", { class: v === k ? "on" : "", onclick: (e) => { k = v; for (const b of kindSeg.children) b.classList.toggle("on", b === e.currentTarget); hint(); } }, name)));
  const hintEl = h("span", { class: "faint small grow" });
  const hint = () => { hintEl.textContent = k === "obvious" ? "The giveaway, in your own words. Becomes a card too." : k === "indicator" ? "What questions call this answer (“technique”). Notebook only, no card." : "Bold the words you want to remember. Rewrite freely."; };
  hint();
  const bold = () => { editor.focus(); document.execCommand("bold"); };
  const save = async () => {
    const segments = readSegments(editor);
    if (!segments.map((s) => s.t).join("").trim()) return toast("Write the clue first.", "bad");
    if (!answer.value.trim()) return toast("Which answer is this clue for?", "bad");
    try {
      if (clue) {
        const saved = await server.updateClue(clue.id, { segments, answer: answer.value, kind: k });
        S.clues = S.clues.map((c) => (c.id === saved.id ? saved : c));
      } else {
        const saved = await server.addClue({
          answer: answer.value, answer_full: ctx?.answerFull || "", category: ctx?.category || "", subcategory: ctx?.alt || ctx?.subcategory || "", segments, source, kind: k,
        });
        S.clues.push(saved);
        S.justSaved = saved.id;
        setTimeout(() => { S.justSaved = null; }, 1500);
      }
      closeOverlay();
      const n = progress().clues;
      if (clue) toast(S.settings.lumen_enabled && k !== "indicator" ? "Saved. The Lumen card updates too." : "Saved", "good");
      else toast((k === "indicator" || !S.settings.lumen_enabled ? "Saved to your notebook" : "Saved. A flashcard is on its way to Lumen") + ` · ${plural(n, "clue")} today`, "celebrate");
      render();
      pollSoon();
    } catch (e) {
      toast(e.message, "bad");
    }
  };
  editor.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); save(); }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") { e.preventDefault(); bold(); }
  });
  editor.addEventListener("paste", (e) => {
    e.preventDefault();
    document.execCommand("insertText", false, (e.clipboardData.getData("text/plain") || "").replace(/\s+/g, " "));
  });
  answer.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); });
  overlay([
    h("div", { class: "modal-head" }, h("h3", {}, clue ? "Edit clue" : "New clue"), h("button", { class: "icon-btn", onclick: closeOverlay }, icon("x"))),
    h("label", { class: "field" }, h("span", {}, "Answer"), answer),
    h("div", { class: "field" }, h("span", {}, "Kind"), kindSeg),
    h("label", { class: "field" }, h("span", {}, "Text"), editor),
    h("div", { class: "composer-foot" },
      h("button", { class: "btn", onmousedown: (e) => e.preventDefault(), onclick: bold, title: "Bold the selected words (⌘B)" }, h("b", {}, "B"), " Bold selection"),
      hintEl,
      h("button", { class: "btn", onclick: closeOverlay }, "Cancel"),
      h("button", { class: "btn primary", onclick: save }, clue ? "Save" : "Save clue", h("kbd", {}, "↵"))
    ),
  ], "composer");
  editor.focus();
  const r = document.createRange();
  r.selectNodeContents(editor);
  r.collapse(false);
  getSelection().removeAllRanges();
  getSelection().addRange(r);
}

// ------------------------------------------------------------------ selection popover + phrase lookup

let pop = null;
function hidePop() {
  pop?.remove();
  pop = null;
}

document.addEventListener("mouseup", (e) => {
  if (e.target.closest?.(".selpop")) return;
  setTimeout(() => {
    hidePop();
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const start = (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement)?.closest(".sent-text");
    const end = (range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement)?.closest(".sent-text");
    const phrase = sel.toString().replace(/\s+/g, " ").trim();
    if (!start || start !== end || phrase.length < 2 || phrase.length > 160) return;
    const meta = sentMeta.get(start);
    if (!meta) return;
    const before = document.createRange();
    before.selectNodeContents(start);
    before.setEnd(range.startContainer, range.startOffset);
    const s = before.toString().length;
    const rect = range.getBoundingClientRect();
    pop = h("div", { class: "selpop", onmousedown: (ev) => ev.preventDefault() },
      h("button", { onclick: () => { hidePop(); openLookup(phrase); } }, icon("search", 14), "Look up in database"),
      h("button", { onclick: () => openComposer({ ...meta, boldRange: [s, s + sel.toString().length] }) }, icon("plus", 14), "Clue with this bold")
    );
    document.body.append(pop);
    const w = pop.offsetWidth;
    pop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, rect.left + rect.width / 2 - w / 2)) + "px";
    pop.style.top = window.scrollY + rect.top - pop.offsetHeight - 8 + "px";
  }, 0);
});
document.addEventListener("mousedown", (e) => { if (!e.target.closest?.(".selpop")) hidePop(); });

async function openLookup(phrase) {
  const body = h("div", { class: "lookup-body" }, h("div", { class: "panel-empty" }, h("div", { class: "spinner" }), "Searching every question…"));
  overlay([
    h("div", { class: "modal-head" }, h("h3", {}, "“" + phrase + "”"), h("button", { class: "icon-btn", onclick: closeOverlay }, icon("x"))),
    body,
  ], "lookup");
  try {
    const r = await lookupPhrase(phrase, S.filters.diffs);
    const total = r.tossups + r.bonuses;
    const top = r.answers[0]?.count || 1;
    const verdict = total === 0 ? "This exact wording never appears. Try fewer words."
      : total <= 2 ? "Barely used. Probably not worth a flashcard on its own."
      : r.answers[0].count / Math.max(1, r.answers.reduce((a, b) => a + b.count, 0)) > 0.6 ? `Strong clue: it nearly always points to ${r.answers[0].answer}.`
      : "Used for several different answers, so it needs context to be useful.";
    body.replaceChildren(
      h("div", { class: "lookup-sum" }, h("b", {}, plural(r.tossups, "tossup")), " and ", h("b", {}, plural(r.bonuses, "bonus", "bonuses")),
        S.filters.diffs.length ? " at your levels" : "", total > 200 ? " (answers below from the first 200)" : ""),
      h("div", { class: "note" }, verdict),
      h("div", { class: "label" }, "Answers it points to"),
      r.answers.slice(0, 12).map((a) =>
        h("details", { class: "lk" },
          h("summary", {}, h("span", { class: "bar", style: `width:${Math.max(4, (a.count / top) * 100)}%` }), h("span", { class: "ptext" }, a.answer), h("span", { class: "pcount" }, a.count)),
          a.samples.map((s) => h("div", { class: "example" }, h("div", { class: "src" }, `${s.set} · level ${s.difficulty}`), h("div", { class: "plain-sent" }, s.text))),
          h("button", { class: "btn mini", onclick: () => { closeOverlay(); exploreAnswer(a.answer, a.samples[0]?.category, a.samples[0]?.subcategory); } }, "Explore this answer", icon("arrow", 13))
        )
      )
    );
  } catch (e) {
    body.replaceChildren(h("div", { class: "panel-empty" }, e.message));
  }
}

// ------------------------------------------------------------------ study: setup

const DIFF_SHORT = { 1: "MS", 2: "Easy HS", 3: "Regular HS", 4: "Hard HS", 5: "Nationals HS", 6: "Easy college", 7: "Medium college", 8: "Regionals", 9: "Nationals", 10: "Open" };

function toggleDiff(n) {
  const d = S.filters.diffs;
  S.filters.diffs = d.includes(n) ? d.filter((x) => x !== n) : [...d, n].sort((a, b) => a - b);
  S.queue = [];
  persistUi();
  render();
}
function toggleCat(cat) {
  if (S.filters.cats[cat]) delete S.filters.cats[cat];
  else S.filters.cats[cat] = true;
  S.queue = [];
  persistUi();
  render();
}
function toggleSub(cat, sub) {
  const all = CATEGORIES[cat];
  let cur = S.filters.cats[cat] === true ? [...all] : [...(S.filters.cats[cat] || [])];
  cur = cur.includes(sub) ? cur.filter((x) => x !== sub) : [...cur, sub];
  if (!cur.length) delete S.filters.cats[cat];
  else S.filters.cats[cat] = cur.length === all.length ? true : cur;
  S.queue = [];
  persistUi();
  render();
}

function toggleAlt(parent, alt) {
  const cur = S.filters.alts[parent] || [];
  const next = cur.includes(alt) ? cur.filter((x) => x !== alt) : [...cur, alt];
  if (next.length && next.length < ALTERNATES[parent].length) S.filters.alts[parent] = next;
  else delete S.filters.alts[parent]; // none or all picked both mean "all of it"
  S.queue = [];
  persistUi();
  render();
}

function filterSummary() {
  const active = activeAlternates(S.filters);
  const fine = (name) => (active.includes(name) && S.filters.alts[name]?.length ? `${name} (${S.filters.alts[name].join(", ")})` : name);
  const cats = Object.entries(S.filters.cats).map(([c, subs]) => (subs === true ? fine(c) : subs.map(fine).join(", ")));
  const d = S.filters.diffs;
  return [
    S.kind === "bonus" ? "Bonuses" : "Tossups",
    cats.length ? cats.join(", ") : "All categories",
    d.length ? "Level " + d.join(", ") : "All levels",
  ].join("  ·  ");
}

function greeting() {
  const hr = new Date().getHours();
  return hr < 5 ? "Studying late" : hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening";
}

function statTile(value, label, iconName, cls = "") {
  return h("div", { class: "stat " + cls }, h("span", { class: "stat-icon" }, icon(iconName, 18)), h("div", {}, h("div", { class: "stat-value" }, value), h("div", { class: "stat-label" }, label)));
}

function setupView() {
  const chosenWithSubs = Object.keys(CATEGORIES).filter((c) => S.filters.cats[c] && CATEGORIES[c].length);
  const p = progress();
  const fresh = !S.clues.length;
  const modeCard = (v, title, desc, ic) =>
    h("button", { class: "mode" + (S.kind === v ? " on" : ""), onclick: () => { S.kind = v; S.queue = []; persistUi(); render(); } },
      h("span", { class: "mode-icon" }, icon(ic, 20)), h("span", { class: "mode-text" }, h("b", {}, title), h("span", {}, desc)),
      h("span", { class: "mode-check" }, icon("check", 14)));
  return h("div", { class: "setup" },
    h("div", { class: "hero" },
      h("h1", {}, fresh ? "Welcome to Prism" : greeting()),
      h("p", { class: "lede" }, fresh
        ? "Play a question, see which of the clues you missed actually come up again, and write those down. Each clue you save becomes a flashcard in Lumen."
        : p.clues ? `You've written ${plural(p.clues, "clue")} on ${plural(p.answers, "answer")} today. Keep going.` : "Pick up where you left off. Every clue you save becomes a flashcard in Lumen.")),
    fresh ? null : h("div", { class: "stats" },
      statTile(p.clues, "clues today", "pencil", p.clues ? "lit" : ""),
      statTile(p.streak, p.streak === 1 ? "day streak" : "days in a row", "flame", p.streak >= 2 ? "lit" : ""),
      statTile(S.clues.length, "in your notebook", "book"),
      statTile(S.lumen.synced || 0, "cards in Lumen", "layers")),
    h("section", { class: "card setup-card" },
      h("div", { class: "fgroup" }, h("div", { class: "label" }, "Question type"),
        h("div", { class: "modes" },
          modeCard("tossup", "Tossups", "Read clue by clue. Buzz when you know it.", "bolt"),
          modeCard("bonus", "Bonuses", "A lead-in, then three parts to answer.", "layers"))),
      h("div", { class: "fgroup" }, h("div", { class: "label" }, "Difficulty", h("span", { class: "label-hint" }, S.filters.diffs.length ? "" : "Every level")),
        h("div", { class: "chips" }, DIFFICULTIES.map(([n, name]) =>
          h("button", { class: "chip" + (S.filters.diffs.includes(n) ? " on" : ""), title: name, onclick: () => toggleDiff(n) }, h("b", {}, n), DIFF_SHORT[n])))),
      h("div", { class: "fgroup" }, h("div", { class: "label" }, "Categories", h("span", { class: "label-hint" }, Object.keys(S.filters.cats).length ? "" : "Every category")),
        h("div", { class: "chips" }, Object.keys(CATEGORIES).map((c) =>
          h("button", { class: "chip cat" + (S.filters.cats[c] ? " on" : ""), style: catStyle(c), onclick: () => toggleCat(c) }, catDot(c), c))),
        chosenWithSubs.length || activeAlternates(S.filters).length ? h("div", { class: "subs" },
          chosenWithSubs.map((c) =>
            h("div", { class: "subrow", style: catStyle(c) }, h("span", { class: "subrow-name" }, catDot(c), c),
              h("div", { class: "chips" }, CATEGORIES[c].map((s) => {
                const on = S.filters.cats[c] === true || S.filters.cats[c].includes(s);
                return h("button", { class: "chip sub" + (on ? " on" : ""), onclick: () => toggleSub(c, s) }, s.replace(" " + c, "").replace(" Fine Arts", ""));
              })))),
          activeAlternates(S.filters).map((parent) =>
            h("div", { class: "subrow alt" }, h("span", { class: "subrow-name" }, parent === "Literature" ? "Lit. type" : parent),
              h("div", { class: "chips" }, ALTERNATES[parent].map((a) =>
                h("button", { class: "chip sub" + ((S.filters.alts[parent] || []).includes(a) ? " on" : ""), onclick: () => toggleAlt(parent, a) }, a)),
                !(S.filters.alts[parent] || []).length ? h("span", { class: "faint small" }, "all") : null)))) : null)),
    h("div", { class: "actionbar" },
      h("div", { class: "actionbar-text" }, h("b", {}, S.kind === "bonus" ? "Bonuses" : "Tossups"), h("span", {}, filterSummary().split("  ·  ").slice(1).join(" · "))),
      h("button", { class: "btn primary big", onclick: nextQuestion }, "Start studying", icon("arrow", 18), h("kbd", {}, "N")))
  );
}

// ------------------------------------------------------------------ study: play

let readTimer = 0;
function stopReading() {
  clearInterval(readTimer);
  readTimer = 0;
}

async function nextQuestion() {
  stopReading();
  closeOverlay();
  S.review = null;
  S.phase = "loading";
  render();
  try {
    if (!S.queue.length) S.queue = await randomQuestions(S.filters, S.kind, 6);
    const q = S.queue.shift();
    if (!q) throw new Error("No questions match those filters. Loosen them and try again.");
    S.q = q;
    if (S.kind === "bonus") {
      S.bonus = { part: 0, results: [], shown: false, note: "" };
      S.phase = "bonus";
    } else {
      const sents = sentences(q.question_sanitized);
      S.read = { sents, words: sents.join(" ").split(" "), shown: 0, done: false, note: "", buzzAt: -1 };
      S.phase = "reading";
      startReading();
    }
  } catch (e) {
    S.phase = "setup";
    toast(e.message, "bad");
  }
  render();
}

function startReading() {
  stopReading();
  readTimer = setInterval(() => {
    const r = S.read;
    if (!r || S.phase !== "reading") return stopReading();
    r.shown++;
    const el = document.getElementById("reading-text");
    if (el) el.textContent = r.words.slice(0, r.shown).join(" ");
    const bar = document.querySelector(".read-progress span");
    if (bar) bar.style.width = Math.round((100 * r.shown) / r.words.length) + "%";
    if (r.shown >= r.words.length) {
      r.done = true;
      stopReading();
      render();
    }
  }, S.speed);
}

function buzz() {
  if (S.phase !== "reading") return;
  stopReading();
  S.read.buzzAt = S.read.shown;
  S.phase = "answering";
  render();
}

function sentenceOfWord(sents, wordIdx) {
  let n = 0;
  for (let i = 0; i < sents.length; i++) {
    n += sents[i].split(" ").length;
    if (wordIdx <= n) return i;
  }
  return sents.length - 1;
}

async function submitAnswer(given) {
  const q = S.q;
  if (!given.trim()) return toReview("wrong");
  try {
    const res = await checkAnswer(q.answer, given);
    if (res.directive === "accept") return toReview("correct", given);
    if (res.directive === "prompt") {
      S.read.note = res.directedPrompt ? `Prompt: ${res.directedPrompt}` : "Prompt: be more specific.";
      return render();
    }
    return toReview("wrong", given);
  } catch {
    toReview("unsure", given);
  }
}

function tossupItem(q) {
  const ctx = makeCtx({ answerHtml: q.answer, answerPlain: q.answer_sanitized, category: q.category, subcategory: q.subcategory, alt: q.alternate_subcategory, selfId: q._id });
  return { ctx, sents: S.read.sents, missed: [], source: q.set?.name || "", label: "" };
}

function toReview(status, given = "") {
  stopReading();
  const r = S.read;
  const item = tossupItem(S.q);
  const buzzSent = r.buzzAt > 0 ? sentenceOfWord(r.sents, r.buzzAt) : -1;
  item.missed = r.sents.map((_, i) => (status === "correct" ? i < buzzSent : true));
  S.review = { items: [item], cur: 0, status, given, buzzSent, kind: "tossup" };
  S.phase = "review";
  render();
  window.scrollTo(0, 0);
  loadCtx(item.ctx);
}

function setStatus(status) {
  const rv = S.review;
  rv.status = status;
  const item = rv.items[0];
  const cut = rv.buzzSent >= 0 ? rv.buzzSent : item.sents.length - 1;
  item.missed = item.sents.map((_, i) => (status === "correct" ? i < cut : true));
  render();
}

function meta(q) {
  return h("div", { class: "qmeta" },
    h("span", {}, q.set?.name || ""), h("span", {}, (q.category === q.subcategory ? q.category : `${q.category} › ${q.subcategory}`) + (q.alternate_subcategory ? ` › ${q.alternate_subcategory}` : "")), h("span", {}, `Level ${q.difficulty}`));
}

function readingView() {
  const r = S.read;
  const answering = S.phase === "answering";
  const input = h("input", { class: "input big", placeholder: "Your answer", autocomplete: "off",
    onkeydown: (e) => { if (e.key === "Enter") submitAnswer(e.target.value); e.stopPropagation(); } });
  const view = h("div", { class: "stage" },
    h("div", { class: "filterbar" }, h("span", {}, filterSummary()), h("button", { class: "link", onclick: () => { stopReading(); S.phase = "setup"; render(); } }, "Change")),
    h("div", { class: "card question" },
      meta(S.q),
      h("div", { class: "read-progress" }, h("span", { style: `width:${Math.round((100 * r.shown) / Math.max(1, r.words.length))}%` })),
      h("div", { class: "reading", id: "reading-text" }, r.words.slice(0, r.shown).join(" ")),
      answering
        ? h("div", { class: "answer-row" }, input,
            h("button", { class: "btn primary", onclick: () => submitAnswer(input.value) }, "Check", h("kbd", {}, "↵")),
            r.note ? h("div", { class: "prompt-note" }, r.note) : null)
        : h("div", { class: "controls" },
            h("button", { class: "btn primary big", onclick: buzz }, "Buzz", h("kbd", {}, "space")),
            h("button", { class: "btn", onclick: () => toReview("none") }, r.done ? "I don't know it" : "Skip to the answer", h("kbd", {}, "S")),
            h("label", { class: "speed" }, "Speed",
              h("input", { type: "range", min: "60", max: "500", step: "20", value: 560 - S.speed, oninput: (e) => { S.speed = 560 - +e.target.value; persistUi(); if (S.phase === "reading" && !r.done) startReading(); } })))
    )
  );
  if (answering) input.dataset.autofocus = "1";
  return view;
}

// ------------------------------------------------------------------ study: bonus

async function bonusSubmit(given) {
  const b = S.bonus;
  const q = S.q;
  let ok = false;
  if (given.trim()) {
    try {
      const res = await checkAnswer(q.answers[b.part], given);
      if (res.directive === "prompt") { b.note = "Prompt: be more specific."; return render(); }
      ok = res.directive === "accept";
    } catch {}
  }
  b.results[b.part] = ok;
  b.shown = true;
  b.note = "";
  render();
}

function bonusNext() {
  const b = S.bonus;
  const q = S.q;
  if (b.part < q.parts.length - 1) {
    b.part++;
    b.shown = false;
    return render();
  }
  const items = q.parts_sanitized.map((part, i) => {
    const ctx = makeCtx({ answerHtml: q.answers[i], answerPlain: q.answers_sanitized[i], category: q.category, subcategory: q.subcategory, alt: q.alternate_subcategory, selfId: q._id + ":" + i });
    const lead = i === 0 ? sentences(q.leadin_sanitized.replace(/\s*for (10|ten) points each[:,.]?\s*$/i, "")) : [];
    const sents = [...lead, ...sentences(part)];
    return { ctx, sents, missed: sents.map(() => !b.results[i]), source: q.set?.name || "", label: `Part ${i + 1}`, got: b.results[i] };
  });
  const firstMiss = Math.max(0, b.results.findIndex((x) => !x));
  S.review = { items, cur: firstMiss, kind: "bonus" };
  S.phase = "review";
  render();
  window.scrollTo(0, 0);
  loadCtx(items[firstMiss].ctx);
}

function bonusView() {
  const b = S.bonus;
  const q = S.q;
  const input = h("input", { class: "input big", placeholder: "Your answer", autocomplete: "off",
    onkeydown: (e) => { if (e.key === "Enter") bonusSubmit(e.target.value); e.stopPropagation(); } });
  const view = h("div", { class: "stage" },
    h("div", { class: "filterbar" }, h("span", {}, filterSummary()), h("button", { class: "link", onclick: () => { S.phase = "setup"; render(); } }, "Change")),
    h("div", { class: "card question" },
      meta(q),
      h("div", { class: "reading" }, q.leadin_sanitized),
      q.parts_sanitized.slice(0, b.part + 1).map((p, i) =>
        h("div", { class: "bpart" },
          h("div", { class: "reading" }, h("span", { class: "pnum" }, i + 1), p),
          i < b.part || b.shown
            ? h("div", { class: "banswer " + (b.results[i] ? "ok" : "no") }, h("span", { html: safeAnswerHtml(q.answers[i]) }),
                h("button", { class: "link", onclick: () => { b.results[i] = !b.results[i]; render(); } }, b.results[i] ? "Got it · undo" : "Missed · I had it"))
            : null)),
      b.shown
        ? h("div", { class: "controls" }, h("button", { class: "btn primary big", onclick: bonusNext }, b.part < q.parts.length - 1 ? "Next part" : "Review the clues", h("kbd", {}, "↵")))
        : h("div", { class: "answer-row" }, input, h("button", { class: "btn primary", onclick: () => bonusSubmit(input.value) }, "Check", h("kbd", {}, "↵")),
            b.note ? h("div", { class: "prompt-note" }, b.note) : null)
    )
  );
  if (!b.shown) input.dataset.autofocus = "1";
  return view;
}

// ------------------------------------------------------------------ study: review

function reviewView() {
  const rv = S.review;
  const item = rv.items[rv.cur];
  const ctx = item.ctx;
  const q = S.q;
  const rows = item.sents.map((text, i) => {
    const marker = h("button", {
      class: "marker " + (item.missed[i] ? "missed" : "knew"),
      title: item.missed[i] ? "You missed this clue. Click if you knew it." : "You knew this. Click to mark it missed.",
      onclick: () => { item.missed[i] = !item.missed[i]; render(); },
    }, item.missed[i] ? "" : icon("check", 12));
    const r = sentRow(ctx, text, { selfDoc: ctx.self, source: item.source, extra: marker, cls: item.missed[i] ? "missed" : "knew" });
    if (rv.kind === "tossup" && i === rv.buzzSent && rv.status !== "none") r.row.querySelector(".sent-side").prepend(h("span", { class: "buzz-flag" }, "you buzzed here"));
    return r;
  });
  const worth = rows.filter((r, i) => item.missed[i] && r.tier === "common").length;
  const missedN = item.missed.filter(Boolean).length;
  let advice = null;
  if (ctx.dossier) {
    const total = totalOthers(ctx);
    if (total < 4) advice = "This answer rarely comes up, so there isn't enough to judge its clues. Consider moving on.";
    else if (!missedN) advice = "You knew every clue here. Nothing to write down unless something on the right is new.";
    else if (worth) advice = `${worth} of the ${plural(missedN, "clue")} you missed ${worth === 1 ? "comes" : "come"} up often. Start there.`;
    else advice = "None of the clues you missed are common ones. Check the list on the right for what writers usually reach for.";
  }

  const result = rv.kind === "tossup"
    ? h("div", { class: "result " + rv.status },
        rv.status === "correct" ? `Correct, on clue ${rv.buzzSent + 1} of ${item.sents.length}`
          : rv.status === "wrong" ? (rv.given ? `“${rv.given}” wasn't it` : "No answer")
          : rv.status === "unsure" ? "Couldn't check your answer" : "Skipped",
        h("button", { class: "link", onclick: () => setStatus(rv.status === "correct" ? "wrong" : "correct") }, rv.status === "correct" ? "Actually I was wrong" : "Actually I was right"))
    : h("div", { class: "seg" }, rv.items.map((it, i) =>
        h("button", { class: i === rv.cur ? "on" : "", onclick: () => { rv.cur = i; render(); if (!it.ctx.dossier && !it.ctx.loading) loadCtx(it.ctx); } },
          it.label, h("span", { class: "pip " + (it.got ? "ok" : "no") }))));

  return h("div", { class: "review" },
    h("div", { class: "review-main" },
      h("div", { class: "filterbar" }, h("span", {}, filterSummary()), h("button", { class: "link", onclick: () => { S.phase = "setup"; render(); } }, "Change")),
      h("div", { class: "card answer-card" + (rv.kind === "tossup" && rv.status === "correct" ? " won" : "") },
        meta(q),
        h("div", { class: "answer-line", html: safeAnswerHtml(ctx.answerHtml || ctx.answerPlain) }),
        h("div", { class: "answer-sub" }, result, rankLine(ctx))),
      advice ? h("div", { class: "advice" + (worth ? " hot" : "") }, h("span", { class: "advice-icon" }, icon(worth ? "target" : "bulb", 18)), h("span", {}, advice)) : null,
      h("div", { class: "card clues" },
        h("div", { class: "label" }, "Clues in this question", h("span", { class: "legend" }, h("mark", { class: "hit h3" }, "common"), h("mark", { class: "hit h2" }, "repeats"), h("mark", { class: "hit h1" }, "once"))),
        rows.map((r) => r.row)),
      myClues(ctx),
      h("div", { class: "next-row" },
        h("button", { class: "btn primary big", onclick: nextQuestion }, "Next question", h("kbd", {}, "N")),
        h("span", { class: "faint small" }, "Tip: select any words in a clue to look them up or bold them."))
    ),
    h("aside", { class: "review-side" }, dossierPanel(ctx))
  );
}

function studyView() {
  if (S.phase === "setup") return setupView();
  if (S.phase === "loading") return h("div", { class: "stage" }, h("div", { class: "panel-empty" }, h("div", { class: "spinner" }), "Finding a question…"));
  if (S.phase === "reading" || S.phase === "answering") return readingView();
  if (S.phase === "bonus") return bonusView();
  return reviewView();
}

// ------------------------------------------------------------------ notebook

function markdown(clues) {
  const out = ["# Quiz Bowl Clues", ""];
  const md = (c) => c.segments.map((s) => (s.b ? `${s.t.startsWith(" ") ? " " : ""}**${s.t.trim()}**${s.t.endsWith(" ") ? " " : ""}` : s.t)).join("");
  for (const [title, answers] of S.nbMode === "day" ? groupByDay(clues) : groupClues(clues)) {
    out.push(`## ${title}`, "");
    for (const [, list] of answers) {
      out.push(`**${list[0].answer}:**`, "");
      for (const c of sortClues(list)) {
        const kind = kindOf(c);
        out.push("- " + (kind === "obvious" ? "Obvious Clue: " + md(c) : kind === "indicator" ? `Indicator is generally “${md(c)}”` : md(c)));
      }
      out.push("");
    }
  }
  return out.join("\n");
}

/** The notebook as a study diary: each day, the answers in the order you met them. */
function groupByDay(clues) {
  const days = new Map();
  const first = new Map(); // an answer belongs to the day you first wrote about it... per day
  for (const c of [...clues].sort((a, b) => a.created - b.created)) {
    const d = new Date(c.created * 1000);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (!days.has(key)) days.set(key, { date: d, answers: new Map() });
    const a = days.get(key).answers;
    const k = answerKey(c.answer);
    if (!a.has(k)) a.set(k, []);
    a.get(k).push(c);
  }
  const today = new Date().toDateString();
  const yesterday = new Date(Date.now() - 864e5).toDateString();
  return [...days.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([, day]) => {
    const ds = day.date.toDateString();
    const label = day.date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
    return [ds === today ? `Today · ${label}` : ds === yesterday ? `Yesterday · ${label}` : label, [...day.answers.entries()]];
  });
}

function groupClues(clues) {
  const cats = new Map();
  for (const c of clues) {
    const cat = c.category || "Other";
    if (!cats.has(cat)) cats.set(cat, new Map());
    const key = answerKey(c.answer);
    if (!cats.get(cat).has(key)) cats.get(cat).set(key, []);
    cats.get(cat).get(key).push(c);
  }
  return [...cats.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([cat, m]) => [cat, [...m.entries()].sort((a, b) => a[1][0].answer.localeCompare(b[1][0].answer))]);
}

function notebookView() {
  const needle = fold(S.nbSearch);
  const shown = needle ? S.clues.filter((c) => fold(c.answer + " " + c.segments.map((s) => s.t).join("")).includes(needle)) : S.clues;
  const groups = S.nbMode === "day" ? groupByDay(shown) : groupClues(shown);
  const answers = groups.reduce((n, [, a]) => n + a.length, 0);
  return h("div", { class: "notebook" },
    h("div", { class: "nb-head" },
      h("div", {}, h("h1", {}, "Notebook"), h("div", { class: "sub-lede" }, h("b", {}, S.clues.length), ` ${S.clues.length === 1 ? "clue" : "clues"} on `, h("b", {}, new Set(S.clues.map((c) => answerKey(c.answer))).size), " answers")),
      h("div", { class: "nb-tools" },
        h("div", { class: "seg" },
          h("button", { class: S.nbMode === "day" ? "on" : "", onclick: () => { S.nbMode = "day"; persistUi(); render(); } }, "By day"),
          h("button", { class: S.nbMode === "subject" ? "on" : "", onclick: () => { S.nbMode = "subject"; persistUi(); render(); } }, "By subject")),
        h("div", { class: "searchbox" }, icon("search", 15), h("input", { class: "input", placeholder: "Search clues", value: S.nbSearch, id: "nb-search",
          oninput: (e) => { S.nbSearch = e.target.value; render(); const el = document.getElementById("nb-search"); el.focus(); el.setSelectionRange(el.value.length, el.value.length); } })),
        h("button", { class: "btn", onclick: async () => { await navigator.clipboard.writeText(markdown(S.clues)); toast("Copied as Markdown", "good"); } }, icon("copy", 15), "Copy"),
        h("button", { class: "btn", onclick: async () => {
          try { const r = await server.exportMarkdown(markdown(S.clues)); toast(`Saved “${r.name}” to Downloads`, "good"); } catch (e) { toast(e.message, "bad"); }
        } }, icon("download", 15), "Save .md"))),
    !S.clues.length
      ? h("div", { class: "card panel-empty big" }, h("span", { class: "empty-icon" }, icon("book", 28)), h("h3", {}, "Your notebook is empty"), h("div", {}, "Clues you write down while studying collect here, grouped by answer, one page per day."), h("button", { class: "btn primary", onclick: () => { S.view = "study"; render(); } }, "Study a question", icon("arrow", 16)))
      : !answers ? h("div", { class: "card panel-empty big" }, h("span", { class: "empty-icon" }, icon("search", 28)), h("h3", {}, "No matches"), h("div", {}, `Nothing in your notebook mentions “${S.nbSearch}”.`), h("button", { class: "btn", onclick: () => { S.nbSearch = ""; render(); } }, "Clear search"))
      : groups.map(([cat, list]) =>
          h("section", { class: "nb-cat", style: catStyle(cat) },
            h("h2", {}, catDot(cat), cat, h("span", { class: "h2-count" }, list.length)),
            h("div", { class: "nb-grid" }, list.map(([, clues]) =>
              h("div", { class: "card nb-answer" },
                h("div", { class: "nb-answer-head" }, h("div", {}, h("h3", {}, clues[0].answer), h("div", { class: "faint small" }, [clues[0].subcategory, plural(clues.length, "clue")].filter(Boolean).join(" · "))),
                  h("button", { class: "link", onclick: () => exploreAnswer(clues[0].answer, clues[0].category, clues[0].subcategory) }, "Explore")),
                h("ul", { class: "bullets" }, sortClues(clues).map((c) => clueItem(c))))))))
  );
}

// ------------------------------------------------------------------ explore

// Every list the frequency chart can show: each subcategory, then its finer parts (Other Science › Math).
const SCOPE_PARAMS = {};
for (const [c, subs] of Object.entries(CATEGORIES)) {
  for (const s of subs.length ? subs : [c]) {
    SCOPE_PARAMS[s] = { category: c, subcategory: s };
    for (const a of c === "Literature" ? [] : ALTERNATES[s] || []) SCOPE_PARAMS[`${s} › ${a}`] = { category: c, subcategory: s, alternateSubcategory: a };
  }
}
const SCOPES = Object.keys(SCOPE_PARAMS);

async function loadFrequency() {
  const ex = S.explore;
  ex.list = null;
  ex.error = "";
  render();
  try {
    const { subcategory, alternateSubcategory } = SCOPE_PARAMS[ex.scope];
    ex.list = await frequencyList(alternateSubcategory ? { subcategory, alternateSubcategory } : { subcategory }, S.filters.diffs, 300);
  } catch (e) {
    ex.error = e.message;
  }
  render();
}

function exploreAnswer(answer, category = "", subcategory = "", alt = "") {
  S.view = "explore";
  const ex = S.explore;
  ex.ctx = makeCtx({ query: answer, category, subcategory, alt });
  if (!ex.list && !ex.error) loadFrequency();
  render();
  window.scrollTo(0, 0);
  loadCtx(ex.ctx);
}

function exploreView() {
  const ex = S.explore;
  const sp = SCOPE_PARAMS[ex.scope];
  const notedKeys = new Map();
  for (const c of S.clues) notedKeys.set(answerKey(c.answer), (notedKeys.get(answerKey(c.answer)) || 0) + 1);
  const needle = fold(ex.filter);
  const list = (ex.list || []).map((it, i) => ({ ...it, rank: i + 1 })).filter((it) => !needle || fold(it.answer).includes(needle));
  const ctx = ex.ctx;
  return h("div", { class: "explore" },
    h("div", { class: "ex-list card" },
      h("div", { class: "ex-controls" },
        h("select", { class: "input", onchange: (e) => { ex.scope = e.target.value; persistUi(); loadFrequency(); } },
          SCOPES.map((s) => h("option", { value: s, selected: s === ex.scope }, s))),
        h("div", { class: "searchbox" }, icon("search", 15),
          h("input", { class: "input", id: "ex-search", placeholder: "Filter, or type any answer and press ↵", value: ex.filter,
            oninput: (e) => { ex.filter = e.target.value; render(); const el = document.getElementById("ex-search"); el.focus(); el.setSelectionRange(el.value.length, el.value.length); },
            onkeydown: (e) => { if (e.key === "Enter" && ex.filter.trim()) exploreAnswer(ex.filter.trim()); } }))),
      h("div", { class: "faint small pad" }, `Most-asked answers${S.filters.diffs.length ? " at level " + S.filters.diffs.join(", ") : ""}`),
      h("div", { class: "ex-rows", "data-scroll": "freq" },
        ex.error ? h("div", { class: "panel-empty" }, ex.error, h("button", { class: "btn", onclick: loadFrequency }, "Try again"))
        : !ex.list ? h("div", { class: "panel-empty" }, h("div", { class: "spinner" }))
        : list.map((it) => {
            const key = answerKey(it.answer);
            return h("button", { class: "ex-row" + (ctx && ctx.parsed.keys.has(key) ? " on" : ""), onclick: () => exploreAnswer(it.answer, sp.category, sp.subcategory, sp.alternateSubcategory) },
              h("span", { class: "rk" }, it.rank), h("span", { class: "nm" }, it.answer),
              notedKeys.has(key) ? h("span", { class: "noted", title: plural(notedKeys.get(key), "clue") + " in your notebook" }, icon("check", 13), notedKeys.get(key)) : null,
              h("span", { class: "pcount" }, it.count));
          }),
        ex.list && !list.length ? h("div", { class: "panel-empty" }, "Not in this list.", h("button", { class: "btn", onclick: () => exploreAnswer(ex.filter.trim()) }, `Search the database for “${ex.filter.trim()}”`)) : null)),
    h("div", { class: "ex-main" },
      !ctx
        ? h("div", { class: "card panel-empty big" }, h("span", { class: "empty-icon" }, icon("compass", 28)), h("h3", {}, "Explore an answer"), h("div", {}, "Pick one from the list to see the clues writers reach for most, or type any answer and press ↵."))
        : [
            h("div", { class: "card answer-card" }, h("div", { class: "answer-line" }, ctx.answer), h("div", { class: "answer-sub" }, rankLine(ctx))),
            myClues(ctx),
            h("div", { class: "card flush" }, dossierPanel(ctx)),
          ])
  );
}

// ------------------------------------------------------------------ settings + Lumen status

function lumenPill() {
  const L = S.lumen;
  let cls = "ok", text = `Lumen · ${plural(L.synced || 0, "card")}`;
  if (!L.enabled) { cls = "off"; text = "Lumen off"; }
  else if (L.state === "missing") { cls = "bad"; text = "Lumen not found"; }
  else if (L.state === "old") { cls = "bad"; text = "Lumen needs updating"; }
  else if (L.state === "off") { cls = "bad"; text = "Lumen's inbox is off"; }
  else if (L.errors) { cls = "bad"; text = `${plural(L.errors, "card")} had a problem`; }
  else if (L.pending && L.state === "closed") { cls = "wait"; text = `${L.pending} waiting for Lumen to open`; }
  else if (L.pending) { cls = "wait"; text = `Adding ${L.pending} to Lumen…`; }
  return h("button", { class: "pill " + cls, title: (L.message ? L.message + " " : "") + "Lumen settings (⌘,)", onclick: openSettings }, h("span", { class: "dot" }), text);
}

function openSettings() {
  const L = S.lumen;
  const set = async (patch) => {
    try {
      const st = await server.settings(patch);
      S.settings = st.settings; S.lumen = st.lumen; S.clues = st.clues;
      render(); openSettings(); pollSoon();
    } catch (e) { toast(e.message, "bad"); }
  };
  const styles = [
    ["answer", "Clue → answer", "The clue on the front with your bold words highlighted. The answer on the back."],
    ["cloze", "Fill in the bold", "The answer is shown, and the bold words are blanked out for you to recall."],
    ["both", "Both", "Two cards for every clue."],
  ];
  const deck = h("input", { class: "input", value: S.settings.deck || "Quizbowl", onchange: (e) => set({ deck: e.target.value.trim() || "Quizbowl" }) });
  const bad = ["missing", "old", "off"].includes(L.state) || L.errors;
  const waiting = L.pending && L.state === "closed";
  const summary = L.errors ? `Lumen couldn't make ${plural(L.errors, "card")}. Hover the red mark beside a clue to see why.`
    : ["missing", "old", "off"].includes(L.state) ? L.message
    : waiting ? `${plural(L.pending, "card")} waiting. They're added the moment you open Lumen.`
    : L.pending ? `Adding ${plural(L.pending, "card")}…`
    : `${plural(L.synced || 0, "card")} in Lumen. Everything is up to date.`;
  overlay([
    h("div", { class: "modal-head" }, h("h3", {}, "Lumen flashcards"), h("button", { class: "icon-btn", onclick: closeOverlay }, icon("x"))),
    h("label", { class: "switch-row" },
      h("input", { type: "checkbox", checked: S.settings.lumen_enabled, onchange: (e) => set({ lumen_enabled: e.target.checked }) }),
      h("div", {}, h("b", {}, "Turn every saved clue into a Lumen card"), h("div", { class: "faint small" }, "Prism hands each clue to Lumen, and Lumen adds the card. It works whether Lumen is open or closed."))),
    S.settings.lumen_enabled ? h("div", { class: "status-box " + (bad ? "error" : waiting ? "busy" : "") },
      h("span", {}, summary),
      L.errors ? h("button", { class: "btn mini", onclick: async () => { const st = await server.sync(); S.lumen = st.lumen; S.clues = st.clues; render(); openSettings(); pollSoon(); } }, "Try again")
        : L.state === "closed" ? h("button", { class: "btn mini", onclick: async () => { try { await server.openLumen(); pollSoon(); } catch (e) { toast(e.message, "bad"); } } }, "Open Lumen") : null) : null,
    h("label", { class: "field" }, h("span", {}, "Deck"), deck, h("span", { class: "faint small" }, `Cards are filed by category, like ${S.settings.deck || "Quizbowl"}::Science.`)),
    h("div", { class: "field" }, h("span", {}, "Card style for new clues"),
      styles.map(([v, name, desc]) =>
        h("label", { class: "radio-row" + (S.settings.card_style === v ? " on" : "") },
          h("input", { type: "radio", name: "style", checked: S.settings.card_style === v, onchange: () => set({ card_style: v }) }),
          h("div", {}, h("b", {}, name), h("div", { class: "faint small" }, desc))))),
    h("div", { class: "faint small" }, `Prism ${S.version || ""}`),
  ], "settings");
}

let pollTimer = 0;
async function poll() {
  clearTimeout(pollTimer);
  try {
    const before = JSON.stringify(S.lumen);
    const L = await server.lumen();
    if (JSON.stringify(L) !== before) {
      const changed = L.synced !== S.lumen.synced || L.pending !== S.lumen.pending || L.errors !== S.lumen.errors;
      S.lumen = L;
      if (changed) await refreshState();
      // repaint the header only: never disturb what the user is doing
      document.querySelector(".pill")?.replaceWith(lumenPill());
      const typing = ["INPUT", "SELECT"].includes(document.activeElement?.tagName) || ["reading", "answering", "bonus"].includes(S.phase);
      if (changed && !typing && !document.querySelector(".backdrop") && getSelection().isCollapsed) render();
    }
  } catch {}
  pollTimer = setTimeout(poll, S.lumen.pending ? 2000 : 8000);
}
function pollSoon() {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(poll, 1200);
}

// ------------------------------------------------------------------ shell

let lastScreen = "";
addEventListener("scroll", () => document.querySelector(".top")?.classList.toggle("scrolled", scrollY > 2), { passive: true });

function render() {
  const app = document.getElementById("app");
  const screen = S.view + ":" + (S.view === "study" ? S.phase : "");
  const scroll = {};
  for (const el of app.querySelectorAll("[data-scroll]")) scroll[el.dataset.scroll] = el.scrollTop;
  const ICON_OF = { study: "target", notebook: "book", explore: "compass" };
  const KEY_OF = { study: 1, notebook: 2, explore: 3 };
  const tab = (id, name) => h("button", { class: S.view === id ? "on" : "", title: `${name} (⌘${KEY_OF[id]})`, "aria-current": S.view === id ? "page" : null, onclick: () => { S.view = id; if (id === "explore" && !S.explore.list) loadFrequency(); render(); } }, icon(ICON_OF[id], 16), name,
    id === "notebook" && S.clues.length ? h("span", { class: "count" }, S.clues.length) : null);
  const view = S.view === "study" ? studyView() : S.view === "notebook" ? notebookView() : exploreView();
  app.replaceChildren(
    h("header", { class: "top" },
      h("div", { class: "brand" }, h("span", { class: "logo", html: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="white" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"><path d="M12 4l8 14H4z"/><path d="M12 4v14" opacity=".55"/></svg>' }), "Prism"),
      h("nav", { class: "nav" }, tab("study", "Study"), tab("notebook", "Notebook"), tab("explore", "Explore")),
      h("div", { class: "top-right" }, lumenPill())),
    h("main", { class: "view-" + S.view + (S.view === "study" ? " phase-" + S.phase : "") + (screen !== lastScreen ? " entering" : "") }, view)
  );
  lastScreen = screen;
  app.querySelector(".top").classList.toggle("scrolled", scrollY > 2);
  for (const el of app.querySelectorAll("[data-scroll]")) if (scroll[el.dataset.scroll]) el.scrollTop = scroll[el.dataset.scroll];
  app.querySelector("[data-autofocus]")?.focus();
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { closeOverlay(); hidePop(); return; }
  const cmd = e.metaKey || e.ctrlKey;
  if (cmd && !e.altKey && !e.shiftKey) {
    const go = { 1: "study", 2: "notebook", 3: "explore" }[e.key];
    if (go) { e.preventDefault(); closeOverlay(); S.view = go; if (go === "explore" && !S.explore.list) loadFrequency(); render(); return; }
    if (e.key === ",") { e.preventDefault(); openSettings(); return; }
    if (e.key.toLowerCase() === "f" && S.view !== "study") { e.preventDefault(); document.getElementById(S.view === "notebook" ? "nb-search" : "ex-search")?.focus(); return; }
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target;
  if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable) return;
  if (document.querySelector(".backdrop") || S.view !== "study") return;
  const k = e.key.toLowerCase();
  if (k === " " && S.phase === "reading") { e.preventDefault(); buzz(); }
  else if (k === "s" && S.phase === "reading") toReview("none");
  else if (k === "n" && (S.phase === "setup" || S.phase === "review")) nextQuestion();
  else if (k === "enter" && S.phase === "bonus" && S.bonus.shown) bonusNext();
});

(async function boot() {
  try {
    await refreshState();
    const ui = S.settings.ui || {};
    if (ui.filters) S.filters = { diffs: ui.filters.diffs || [], cats: ui.filters.cats || {}, alts: ui.filters.alts || {} };
    if (ui.kind) S.kind = ui.kind;
    if (ui.speed) S.speed = ui.speed;
    if (ui.nbMode) S.nbMode = ui.nbMode;
    if (ui.scope && SCOPES.includes(ui.scope)) S.explore.scope = ui.scope;
  } catch (e) {
    toast(e.message, "bad");
  }
  render();
  poll();
})();
