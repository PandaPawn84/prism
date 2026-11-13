// Text analysis: sentences, answer lines, and mining the phrases that keep
// coming up across every question on the same answer.

const STOP = new Set(
  `a an the and or but nor so yet of in on at to from by with without for as into onto upon over under
  about after before between through during against among around near off out up down is are was were be been
  being am do does did done has have had having will would shall should can could may might must it its it's
  he him his she her hers they them their theirs we us our you your i me my this that these those there here
  who whom whose which what when where why how not no than then also both each either neither any all some
  such very more most much many few other another one two three first second third same own only just even
  while if because although though since until unless whether per via s t`.split(/\s+/)
);

// Words that show up in every quizbowl question and never identify a clue.
const GENERIC = new Set(
  `points point ftp name names named naming identify give given gives title titled titular character
  characters work works author authors called known describes described describe used use uses using made
  make makes include includes including included part parts example examples type types kind kinds form
  forms person people man woman figure thing things object objects concept term word words answer question
  following namesake eponymous often usually typically sometimes generally found seen shown said says wrote
  written write created developed proposed introduced discovered began begins ends ended later early earlier
  new old one's e.g i.e etc according due like unlike however despite instead rather still once twice
  appears appear appeared occurs occur occurred results result resulting leads lead led causes cause caused
  takes take took gets get got goes go went comes come came becomes become became large small high low long
  short great good different several various certain common important famous major main original non
  lack lacks lacking contain contains containing produce produces produced show shows allow allows require
  requires involve involves involved occur form formed able thus since ability process way ways case cases
  number amount set sets group groups member members version versions name's whose within`
    .split(/\s+/)
    .map((w) => stem(w))
);

const ABBREV = new Set(
  `mr mrs ms dr st sr jr prof gen col lt sgt capt rev hon vs etc eg ie cf ca no vol fig mt ft op jan feb mar
  apr jun jul aug sep sept oct nov dec inc ltd co u.s e.g i.e`.split(/\s+/)
);

export const stripTags = (s) => (s || "").replace(/<[^>]+>/g, "");

export function fold(s) {
  return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function stem(w) {
  w = w.replace(/['’]s$/, "");
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us") && !w.endsWith("is")) return w.slice(0, -1);
  return w;
}

const WORD = /[\p{L}\p{N}]+(?:['’.\-][\p{L}\p{N}]+)*/gu;

/** Words of a sentence with their character positions and a normalised key. */
export function tokens(text) {
  const out = [];
  for (const m of text.matchAll(WORD)) {
    out.push({ w: m[0], k: stem(fold(m[0])), s: m.index, e: m.index + m[0].length });
  }
  // "For 10 points" is furniture, not a clue: blank it so no phrase can include it
  for (let i = 0; i + 2 < out.length; i++) {
    if (out[i].k === "for" && /^(10|ten|15|20)$/.test(out[i + 1].k) && out[i + 2].k === "point") out[i].k = out[i + 1].k = out[i + 2].k = "";
  }
  for (const t of out) if (t.k === "ftp") t.k = "";
  return out;
}

/** Split a question into its sentences (its clues). */
export function sentences(text) {
  text = (text || "").replace(/\s+/g, " ").trim();
  text = text.replace(/([a-z]{3,})\.([A-Z][a-z])/g, "$1. $2"); // some sets lose the space after a full stop
  const out = [];
  let start = 0;
  const re = /[.?!]["”’)\]]*\s+(?=["“‘(\[]?[A-Z0-9])/g;
  let m;
  while ((m = re.exec(text))) {
    const head = text.slice(start, m.index);
    const last = head.split(/\s+/).pop().replace(/^[("“‘\[]+/, "");
    if (text[m.index] === ".") {
      if (ABBREV.has(last.toLowerCase())) continue; // "Dr. Smith"
      if (/^[A-Z]$/.test(last)) continue; // initials: "J. S. Bach"
      if (/^([A-Za-z]\.)+[A-Za-z]$/.test(last)) continue; // "U.S. Army"
    }
    const piece = text.slice(start, m.index + m[0].length).trim();
    // the power mark belongs to the sentence it interrupts, not its own line
    if (piece.replace(/\(\*\)/, "").trim().length < 3) continue;
    out.push(piece);
    start = m.index + m[0].length;
  }
  const tail = text.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

// ---------------------------------------------------------------- answers

function normAnswer(s) {
  return tokens(stripTags(s).replace(/\(.*?\)/g, " "))
    .map((t) => t.k)
    .filter((k) => !["the", "a", "an"].includes(k))
    .join(" ");
}

/** Pull apart an answer line: "red blood cells [or erythrocytes; prompt on blood]". */
export function parseAnswer(answerHtml, answerPlain) {
  const plain = (answerPlain || stripTags(answerHtml) || "").trim();
  const main = plain.split(/[\[(]/)[0].trim() || plain;
  const mainHtml = (answerHtml || "").split(/[\[(]/)[0];
  const under = [...mainHtml.matchAll(/<u>(.*?)<\/u>/gi)].map((m) => stripTags(m[1]).trim()).filter(Boolean);
  const required = under.join(" ").trim();
  const keys = new Set([normAnswer(main)]);
  if (required.length >= 3) keys.add(normAnswer(required));
  keys.delete("");
  const bracket = (plain.match(/\[(.*)\]/) || [])[1] || "";
  const alts = [];
  for (let part of bracket.split(/;|\bor\b/)) {
    part = part.trim();
    if (/^(prompt|anti-?prompt|do not|don't|reject|before|until|after)/i.test(part)) continue;
    part = part.replace(/^(also )?(accept|or)( either)?( any)?( answers?)?( like| such as| including)?:?/i, "").trim();
    part = part.split(/\b(before|until|after|but|while)\b/)[0].trim();
    if (part.length >= 3 && part.split(" ").length <= 5) alts.push(part);
  }
  return {
    full: plain,
    main,
    required: required.length >= 3 ? required : "",
    search: required.length >= 3 && required.length < main.length ? required : main,
    multi: under.length > 1,
    keys,
    altKeys: new Set(alts.map(normAnswer).filter(Boolean)),
    alts,
  };
}

export function sameAnswer(target, candidate) {
  for (const k of candidate.keys) if (target.keys.has(k) || target.altKeys.has(k)) return true;
  return false;
}

/** Only bold / italic / underline survive from an API answer line. */
export function safeAnswerHtml(s) {
  const esc = (s || "").replace(/&(?!\w+;)/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return esc.replace(/&lt;(\/?)(b|u|i|em|strong)&gt;/gi, "<$1$2>");
}

// ---------------------------------------------------------------- mining

function grams(toks, maxN, fn) {
  for (let i = 0; i < toks.length; i++) {
    if (!toks[i].k || STOP.has(toks[i].k)) continue;
    for (let n = 1; n <= maxN && i + n <= toks.length; n++) {
      const last = toks[i + n - 1];
      if (!last.k) break;
      if (STOP.has(last.k)) continue;
      fn(i, n);
    }
  }
}

const keyOf = (toks, i, n) => {
  let k = toks[i].k;
  for (let j = 1; j < n; j++) k += " " + toks[i + j].k;
  return k;
};

/** Document frequencies from a random sample of the category: what's ordinary there. */
export function buildBackground(texts) {
  const df = new Map();
  for (const text of texts) {
    const seen = new Set();
    for (const sent of sentences(text)) {
      const toks = tokens(sent);
      grams(toks, 2, (i, n) => seen.add(keyOf(toks, i, n)));
    }
    for (const k of seen) df.set(k, (df.get(k) || 0) + 1);
  }
  // single words always matter; pairs only once they repeat
  const out = {};
  for (const [k, v] of df) if (!k.includes(" ") || v >= 2) out[k] = v;
  return { n: texts.length, df: out };
}

/**
 * docs: [{id, kind, sents: [text]}]. Returns an index of the distinctive
 * phrases shared between questions, and the ranked list of common clues.
 */
export function mine(docs, answer, background) {
  const answerWords = new Set();
  for (const t of tokens(answer.full || "")) answerWords.add(t.k);
  // The noun a question hides behind ("these cells", "this author") is in
  // nearly every sentence and says nothing: find it and ignore it.
  const refs = new Map();
  const refForms = new Map();
  for (const doc of docs) {
    doc.toks = doc.sents.map((s) => tokens(s));
    const seen = new Set();
    for (const toks of doc.toks) {
      for (let i = 0; i + 1 < toks.length; i++) {
        if ((toks[i].k === "this" || toks[i].k === "these") && toks[i + 1].k) {
          seen.add(toks[i + 1].k);
          const form = (toks[i].w + " " + toks[i + 1].w).toLowerCase();
          refForms.set(toks[i + 1].k, (refForms.get(toks[i + 1].k) || new Map()).set(form, 1));
        }
      }
    }
    for (const k of seen) refs.set(k, (refs.get(k) || 0) + 1);
  }
  const filler = new Set();
  for (const [k, v] of refs) if (v >= Math.max(2, docs.length * 0.15)) filler.add(k);
  const dull = (k) => STOP.has(k) || GENERIC.has(k) || filler.has(k);
  // "this technique", "these cells": what a question calls the answer before naming it
  const indicators = [...refs.entries()]
    .filter(([k, v]) => v >= Math.max(2, docs.length * 0.15) && !STOP.has(k) && !/^(one|two|three|first|second|same|other|man|woman)$/.test(k))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k, v]) => ({ text: [...refForms.get(k).keys()].sort((a, b) => a.length - b.length)[0], word: k, count: v }));

  const stats = new Map(); // key -> {docs:Set, n, forms:Map, pos:[], where:[]}
  docs.forEach((doc, d) => {
    doc.toks.forEach((toks, si) => {
      grams(toks, 4, (i, n) => {
        if (dull(toks[i].k) || dull(toks[i + n - 1].k)) return; // a clue starts and ends on a real word
        let content = 0;
        for (let j = i; j < i + n; j++) {
          const k = toks[j].k;
          if (!dull(k) && !answerWords.has(k)) content++;
        }
        if (!content) return;
        if (n === 1 && toks[i].k.length < 3 && !/\d/.test(toks[i].k)) return;
        const key = keyOf(toks, i, n);
        let st = stats.get(key);
        if (!st) stats.set(key, (st = { key, n, docs: new Set(), forms: new Map(), pos: [], where: [] }));
        if (!st.docs.has(d)) {
          st.docs.add(d);
          st.where.push([d, si]);
          if (doc.kind === "tossup" && doc.sents.length > 1) st.pos.push(si / (doc.sents.length - 1));
        }
        const form = doc.sents[si].slice(toks[i].s, toks[i + n - 1].e);
        st.forms.set(form, (st.forms.get(form) || 0) + 1);
      });
    });
  });

  const N = docs.length;
  const bgN = background ? background.n : 0;
  const bg = background ? background.df : {};
  const distinctive = (st) => {
    const df = st.docs.size;
    if (st.n >= 3) return true;
    if (!bgN) return st.n === 2 || df >= 2;
    const lift = df / Math.max(N, 1) / (((bg[st.key] || 0) + 1) / (bgN + 2));
    return lift >= (st.n === 1 ? 5 : 2.5);
  };
  // A single everyday word of the field ("force", "protein") is real but weak
  // evidence: it is shown, never counted as a reason to study a clue.
  for (const st of stats.values()) st.topical = st.n === 1 && bgN > 0 && (bg[st.key] || 0) >= 2;
  const index = new Map();
  for (const st of stats.values()) {
    if (st.docs.size >= 2 && distinctive(st)) index.set(st.key, st);
    else if (st.docs.size === 1 && st.n >= 2 && distinctive(st)) index.set(st.key, st); // lets one-off matches show
  }

  // Ranked "common clues": fold short phrases into the longer phrase that explains them.
  const cands = [...index.values()].filter((st) => st.docs.size >= 2);
  cands.sort((a, b) => b.n - a.n || b.docs.size - a.docs.size);
  const kept = [];
  for (const st of cands) {
    const padded = ` ${st.key} `;
    const covered = kept.some((k) => k.n > st.n && ` ${k.key} `.includes(padded) && k.docs.size >= 0.7 * st.docs.size);
    if (!covered) kept.push(st);
  }
  // ...and drop long phrases that are just a strong short phrase plus filler
  const phrases = kept.filter((st) => {
    if (st.n === 1) return true;
    return !kept.some((k) => k !== st && k.n < st.n && ` ${st.key} `.includes(` ${k.key} `) && k.docs.size >= 2.5 * st.docs.size && st.docs.size < 3);
  });
  phrases.sort((a, b) => a.topical - b.topical || b.docs.size - a.docs.size || b.n - a.n);
  for (const st of phrases) {
    st.text = [...st.forms.entries()].sort((a, b) => b[1] - a[1])[0][0];
    st.count = st.docs.size;
    const avg = st.pos.length ? st.pos.reduce((a, b) => a + b, 0) / st.pos.length : null;
    st.stage = avg == null ? "" : avg < 0.34 ? "early" : avg > 0.67 ? "late" : "middle";
  }
  return { index, phrases: phrases.slice(0, 60), N, indicators, filler };
}

/**
 * Which stretches of this sentence recur in the other questions?
 * Returns non-overlapping matches (longest, most frequent first) and how
 * many other questions share anything with the sentence.
 */
export function matchSentence(text, mined, selfDoc = -1) {
  const toks = tokens(text);
  const found = [];
  grams(toks, 4, (i, n) => {
    const st = mined.index.get(keyOf(toks, i, n));
    if (!st) return;
    const count = st.docs.size - (st.docs.has(selfDoc) ? 1 : 0);
    if (count < 1) return;
    found.push({ i, n, s: toks[i].s, e: toks[i + n - 1].e, count, st });
  });
  const weight = (f) => f.count * (1 + 0.6 * (f.n - 1)) * (f.st.topical ? 0.3 : 1);
  found.sort((a, b) => weight(b) - weight(a) || b.n - a.n);
  const used = new Array(toks.length).fill(false);
  const spans = [];
  const others = new Set();
  for (const f of found) {
    let clash = false;
    for (let j = f.i; j < f.i + f.n; j++) clash = clash || used[j];
    if (clash) continue;
    // a one-off single word isn't evidence of anything
    if (f.count < 2 && f.n === 1) continue;
    for (let j = f.i; j < f.i + f.n; j++) used[j] = true;
    spans.push(f);
    for (const d of f.st.docs) if (d !== selfDoc) others.add(d);
  }
  spans.sort((a, b) => a.s - b.s);
  // how many other questions echo this sentence at all, whichever phrase got the highlight
  const strongDocs = new Set();
  for (const f of found) if (f.count >= 2 && !f.st.topical) for (const d of f.st.docs) if (d !== selfDoc) strongDocs.add(d);
  return { spans, shared: strongDocs.size, loose: others.size, best: spans.reduce((m, s) => Math.max(m, s.count), 0) };
}

/** How much attention a clue deserves, given how many other questions echo it. */
export function tier(shared, total) {
  if (total < 4) return "unknown";
  if (shared >= Math.max(3, Math.ceil(total * 0.12))) return "common";
  if (shared >= 2) return "some";
  return "rare";
}
