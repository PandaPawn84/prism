// Talks to qbreader.org (public API, CORS-enabled) and to the local Prism server.

import { buildBackground, mine, parseAnswer, sameAnswer, sentences } from "./text.js";

const QB = "https://www.qbreader.org/api";

export const CATEGORIES = {
  Literature: ["American Literature", "British Literature", "Classical Literature", "European Literature", "World Literature", "Other Literature"],
  History: ["American History", "Ancient History", "European History", "World History", "Other History"],
  Science: ["Biology", "Chemistry", "Physics", "Other Science"],
  "Fine Arts": ["Visual Fine Arts", "Auditory Fine Arts", "Other Fine Arts"],
  Religion: [],
  Mythology: [],
  Philosophy: [],
  "Social Science": [],
  "Current Events": [],
  Geography: [],
  "Other Academic": [],
  "Pop Culture": ["Movies", "Music", "Sports", "Television", "Video Games", "Other Pop Culture"],
};

// qbreader's finer "alternate" subcategories. The key is the subcategory (or
// category) they divide; Literature's are genres that cut across all of it.
export const ALTERNATES = {
  "Other Science": ["Math", "Astronomy", "Computer Science", "Earth Science", "Engineering", "Misc Science"],
  "Other Fine Arts": ["Architecture", "Dance", "Film", "Jazz", "Musicals", "Opera", "Photography", "Misc Arts"],
  "Social Science": ["Anthropology", "Economics", "Linguistics", "Psychology", "Sociology", "Other Social Science"],
  Literature: ["Drama", "Long Fiction", "Poetry", "Short Fiction", "Misc Literature"],
};
const ALT_HOME = { "Other Science": "Science", "Other Fine Arts": "Fine Arts", "Social Science": "Social Science", Literature: "Literature" };

/** Which alternate groups are in play for the current category picks. */
export function activeAlternates(filters) {
  return Object.keys(ALTERNATES).filter((parent) => {
    const picked = (filters.cats || {})[ALT_HOME[parent]];
    if (!picked) return false;
    return parent === ALT_HOME[parent] || picked === true || picked.includes(parent);
  });
}

export const DIFFICULTIES = [
  [1, "Middle school"],
  [2, "Easy high school"],
  [3, "Regular high school"],
  [4, "Hard high school"],
  [5, "National high school"],
  [6, "Easy college"],
  [7, "Medium college"],
  [8, "Regionals college"],
  [9, "Nationals college"],
  [10, "Open"],
];

async function qb(path, params = {}) {
  const url = new URL(QB + path);
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) continue;
    url.searchParams.set(k, Array.isArray(v) ? v.join(",") : v);
  }
  let res;
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await fetch(url);
    if (res.status !== 429) break;
    await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
  }
  if (!res.ok) throw new Error(`qbreader said ${res.status}. Try again in a moment.`);
  return res.json();
}

/** Which categories / subcategories to send for the user's filter. */
function categoryParams(filters) {
  const categories = [];
  const subcategories = [];
  for (const [cat, subs] of Object.entries(filters.cats || {})) {
    const all = CATEGORIES[cat] || [];
    if (!all.length || subs === true || subs.length === all.length) categories.push(cat);
    else subcategories.push(...subs);
  }
  // qbreader reads this as: every listed category in full, plus the listed subcategories.
  // Its alternate list only filters questions that have an alternate, so once
  // any group is narrowed, every other group in play has to be listed in full.
  const active = activeAlternates(filters);
  const picks = (p) => ((filters.alts || {})[p] || []).filter((a) => ALTERNATES[p].includes(a));
  let alternateSubcategories = [];
  if (active.some((p) => picks(p).length)) {
    alternateSubcategories = active.flatMap((p) => (picks(p).length ? picks(p) : ALTERNATES[p]));
  }
  return { categories, subcategories, alternateSubcategories };
}

export async function randomQuestions(filters, kind, number = 8) {
  const params = { ...categoryParams(filters), difficulties: filters.diffs, number };
  const data = await qb(kind === "bonus" ? "/random-bonus" : "/random-tossup", params);
  return kind === "bonus" ? data.bonuses : data.tossups;
}

export async function checkAnswer(answerline, givenAnswer) {
  return qb("/check-answer", { answerline, givenAnswer });
}

const freqCache = new Map();
export async function frequencyList(scope, diffs, limit = 300) {
  // scope: {category} or {subcategory}
  const key = JSON.stringify([scope, diffs, limit]);
  if (!freqCache.has(key)) {
    freqCache.set(
      key,
      qb("/frequency-list", { ...scope, difficulties: diffs, limit, questionType: "all" })
        .then((d) => d.frequencyList || [])
        .catch((e) => {
          freqCache.delete(key);
          throw e;
        })
    );
  }
  return freqCache.get(key);
}

// ---- background sample: what words are ordinary in this category ----
const bgCache = new Map();
export function background(category) {
  if (!category) return Promise.resolve(null);
  if (!bgCache.has(category)) {
    bgCache.set(
      category,
      (async () => {
        const key = "prism:bg:" + category;
        try {
          const saved = JSON.parse(localStorage.getItem(key) || "null");
          if (saved && saved.n) return saved;
        } catch {}
        try {
          const data = await qb("/random-tossup", { categories: [category], number: 150 });
          const bg = buildBackground(data.tossups.map((t) => t.question_sanitized));
          try {
            localStorage.setItem(key, JSON.stringify(bg));
          } catch {}
          return bg;
        } catch {
          bgCache.delete(category);
          return null;
        }
      })()
    );
  }
  return bgCache.get(category);
}

// ---- dossier: every question on one answer ----
const rawCache = new Map();

function fetchAnswer(query, multi) {
  const key = query.toLowerCase() + "|" + multi;
  if (!rawCache.has(key)) {
    rawCache.set(
      key,
      qb("/query", {
        queryString: query,
        searchType: "answer",
        questionType: "all",
        maxReturnLength: 400,
        ignoreWordOrder: multi ? "true" : undefined,
      }).catch((e) => {
        rawCache.delete(key);
        throw e;
      })
    );
  }
  return rawCache.get(key);
}

const srcOf = (q) => ({ set: q.set?.name || "", year: q.set?.year || 0, difficulty: q.difficulty, category: q.category, subcategory: q.subcategory });

/**
 * Everything the database has on one answer.
 * opts: {answerHtml, answerPlain} or {query}; diffs = restrict to these levels (or null).
 */
export async function loadDossier(opts, { diffs = null, strict = true, category = "" } = {}) {
  const target = opts.query ? parseAnswer("", opts.query) : parseAnswer(opts.answerHtml, opts.answerPlain);
  const query = opts.query || target.search;
  const [raw, bg] = await Promise.all([fetchAnswer(query, !opts.query && target.multi), background(category)]);
  const docs = [];
  let found = 0;
  const cats = {};
  const subs = {};
  const keep = (answerHtml, answerPlain, difficulty) => {
    found++;
    if (strict && !sameAnswer(target, parseAnswer(answerHtml, answerPlain))) return false;
    return !diffs || !diffs.length || diffs.includes(difficulty);
  };
  for (const t of raw.tossups.questionArray) {
    if (!keep(t.answer, t.answer_sanitized, t.difficulty)) continue;
    docs.push({ id: t._id, kind: "tossup", sents: sentences(t.question_sanitized), answer: t.answer_sanitized, ...srcOf(t) });
    cats[t.category] = (cats[t.category] || 0) + 1;
    subs[t.subcategory] = (subs[t.subcategory] || 0) + 1;
  }
  for (const b of raw.bonuses.questionArray) {
    (b.answers_sanitized || []).forEach((a, i) => {
      if (!keep((b.answers || [])[i], a, b.difficulty)) return;
      docs.push({ id: b._id + ":" + i, kind: "bonus", sents: sentences(b.parts_sanitized[i]), answer: a, leadin: b.leadin_sanitized, ...srcOf(b) });
      cats[b.category] = (cats[b.category] || 0) + 1;
      subs[b.subcategory] = (subs[b.subcategory] || 0) + 1;
    });
  }
  docs.sort((a, b) => b.year - a.year);
  const mined = mine(docs, target, bg);
  const topCat = Object.entries(cats).sort((a, b) => b[1] - a[1])[0];
  const topSub = Object.entries(subs).sort((a, b) => b[1] - a[1])[0];
  return {
    query,
    target,
    docs,
    mined,
    tossups: docs.filter((d) => d.kind === "tossup").length,
    bonuses: docs.filter((d) => d.kind === "bonus").length,
    found,
    truncated: raw.tossups.count > raw.tossups.questionArray.length || raw.bonuses.count > raw.bonuses.questionArray.length,
    category: topCat ? topCat[0] : "",
    subcategory: topSub ? topSub[0] : "",
  };
}

/** Where does this exact phrase show up, and which answers does it point to? */
export async function lookupPhrase(phrase, diffs) {
  const data = await qb("/query", {
    queryString: phrase,
    searchType: "question",
    questionType: "all",
    exactPhrase: "true",
    maxReturnLength: 200,
    difficulties: diffs,
  });
  const groups = new Map();
  const add = (answerHtml, answerPlain, text, src) => {
    const a = parseAnswer(answerHtml, answerPlain);
    const key = [...a.keys][0] || a.main.toLowerCase();
    if (!groups.has(key)) groups.set(key, { answer: a.main, count: 0, samples: [] });
    const g = groups.get(key);
    g.count++;
    const needle = phrase.toLowerCase();
    const hit = sentences(text).find((s) => s.toLowerCase().includes(needle));
    if (hit && g.samples.length < 3) g.samples.push({ text: hit, ...src });
  };
  for (const t of data.tossups.questionArray) add(t.answer, t.answer_sanitized, t.question_sanitized, srcOf(t));
  for (const b of data.bonuses.questionArray) {
    const needle = phrase.toLowerCase();
    (b.parts_sanitized || []).forEach((p, i) => {
      if (p.toLowerCase().includes(needle)) add((b.answers || [])[i], b.answers_sanitized[i], p, srcOf(b));
    });
  }
  return {
    phrase,
    tossups: data.tossups.count,
    bonuses: data.bonuses.count,
    answers: [...groups.values()].sort((a, b) => b.count - a.count),
  };
}

// ---- local server ----
async function local(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { "X-Prism-Token": window.PRISM_TOKEN, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Prism's server didn't answer. Is it still running?");
  return data;
}

export const server = {
  state: () => local("GET", "/api/state"),
  addClue: (clue) => local("POST", "/api/clues", clue),
  updateClue: (id, patch) => local("POST", `/api/clues/${id}`, patch),
  deleteClue: (id) => local("POST", `/api/clues/${id}/delete`, {}),
  settings: (patch) => local("POST", "/api/settings", patch),
  lumen: () => local("GET", "/api/lumen"),
  sync: () => local("POST", "/api/lumen/sync", {}),
  openLumen: () => local("POST", "/api/lumen/open", {}),
  exportMarkdown: (markdown) => local("POST", "/api/export", { markdown }),
};
