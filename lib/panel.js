// The opinion panel: who is asked (built from official statistics) and how their answers are added up.
// Pure functions, no network. Used by the server (api/panel.js), the page (panel.html), the accuracy test (eval/run.mjs) and the unit tests.
import POP from "./nl-population.js";

export const CHUNK = 10;               // respondents per AI call
export const SIZES = [50, 100, 200];

export function rng(seed) {            // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shuffle(a, rnd) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/** Largest-remainder quota: n items split over {key: share}, in key order. */
export function quota(shares, n) {
  const e = Object.entries(shares), tot = e.reduce((s, [, v]) => s + v, 0);
  const q = e.map(([k, v]) => ({ k, x: (v / tot) * n })).map((o) => ({ ...o, c: Math.floor(o.x) }));
  let left = n - q.reduce((s, o) => s + o.c, 0);
  for (const o of [...q].sort((a, b) => (b.x - b.c) - (a.x - a.c))) { if (left-- <= 0) break; o.c++; }
  return q.flatMap((o) => Array(o.c).fill(o.k));
}
function draw(shares, rnd) { let u = rnd() * Object.values(shares).reduce((s, v) => s + v, 0), last; for (const [k, v] of Object.entries(shares)) { last = k; if ((u -= v) <= 0) return k; } return last; }

/** n synthetic adults. Sex x age x education, urbanity and 2025 vote match the national shares by quota; work, household and housing are drawn given age, sex and education. */
export function buildPanel(n, seed = 1) {
  const rnd = rng(seed * 7919 + n);
  const cells = shuffle(quota(POP.joint, n), rnd), urban = shuffle(quota(POP.urban, n), rnd), vote = shuffle(quota(POP.vote, n), rnd);
  return cells.map((c, i) => {
    const [sex, band, edu] = c.split("|");
    const [lo, hi] = band === "75+" ? [75, 89] : band.split("-").map(Number);
    const household = draw(POP.household[`${sex}|${band}`], rnd);
    return {
      id: i + 1, sex, band, age: lo + Math.floor(rnd() * (hi - lo + 1)), edu, urban: urban[i], vote: vote[i], household,
      work: band === "75+" ? "inactive" : draw(POP.work[c], rnd),
      housing: household === "parental_home" ? "parents" : draw(POP.tenure[band], rnd),
    };
  });
}

const T = {
  sex: { m: "man", f: "woman" },
  edu: { low: "lower education (primary, vmbo or mbo-1)", mid: "middle education (havo, vwo or mbo 2-4)", high: "higher education (hbo or university)" },
  work: { permanent: "employee with a permanent contract", flexible: "employee on a flexible or temporary contract", self: "self-employed", unemployed: "unemployed and looking for work" },
  household: { parental_home: "lives with parents", single: "lives alone", couple: "lives with partner, no children at home", couple_kids: "lives with partner and children", single_parent: "single parent with children at home" },
  housing: { owner: "home owner", social_rent: "rents from a housing association", private_rent: "rents privately" },
  urban: { very_urban: "very urban area", urban: "urban area", moderate: "moderately urban area", low: "small town or suburb", rural: "rural area" },
};
export function describe(p) {
  const work = p.work !== "inactive" ? T.work[p.work] : p.age >= 67 ? "retired" : p.age < 27 && p.edu !== "low" ? "not in paid work, probably studying" : "not in paid work and not looking";
  const vote = p.vote === "none" ? "did not vote in 2025" : p.vote === "other" ? "voted for a very small party in 2025" : `voted ${p.vote} in 2025`;
  return `#${p.id}: ${T.sex[p.sex]}, ${p.age}; ${T.edu[p.edu]}; ${work}; ${T.household[p.household]}${p.housing === "parents" ? "" : `; ${T.housing[p.housing]}`}; ${T.urban[p.urban]}; ${vote}`;
}

/** Validates the AI's answers for one group of respondents. Returns only complete answers for people who were really asked; shares sum to 1. */
export function cleanAnswers(raw, people) {
  const ids = new Set(people.map((p) => p.id)), out = new Map();
  for (const r of Array.isArray(raw) ? raw : []) {
    const id = Number(r?.id), v = [r?.for, r?.neutral, r?.against].map(Number);
    if (!ids.has(id) || out.has(id) || v.some((x) => !Number.isFinite(x) || x < 0)) continue;
    const s = v[0] + v[1] + v[2]; if (s < 50 || s > 150) continue;
    out.set(id, { id, for: v[0] / s, neutral: v[1] / s, against: v[2] / s, reason: String(r.reason ?? "").slice(0, 240), change: String(r.change ?? "").slice(0, 180) });
  }
  return [...out.values()];
}

const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
export const lean = (a) => (a.for > a.against && a.for > a.neutral ? "for" : a.against > a.for && a.against > a.neutral ? "against" : "neutral");

/** Overall shares plus a 90% range from resampling respondents. The range covers only who happened to be in the panel, not the AI's own error. */
export function aggregate(answers, seed = 1, B = 2000) {
  if (!answers.length) return null;
  const pick = (k) => mean(answers.map((a) => a[k])), rnd = rng(seed + 17), n = answers.length, boot = [];
  // each respondent is a chance, not a fixed vote: the draw also decides which way they answer
  for (let b = 0; b < B; b++) { let f = 0; for (let i = 0; i < n; i++) if (rnd() < answers[Math.floor(rnd() * n)].for) f++; boot.push(f / n); }
  boot.sort((x, y) => x - y);
  return { n, for: pick("for"), neutral: pick("neutral"), against: pick("against"), lo: boot[Math.floor(B * 0.05)], hi: boot[Math.floor(B * 0.95)] };
}

export const BLOC = (v) => (v === "none" ? "nonvoter" : ["PVV", "JA21", "FvD", "BBB", "SGP"].includes(v) ? "right" : ["D66", "CDA", "VVD", "ChristenUnie", "Volt", "50PLUS"].includes(v) ? "centre" : v === "other" ? null : "left");
const DIMS = {
  age: (p) => (p.age < 35 ? "18-34" : p.age < 65 ? "35-64" : "65+"), edu: (p) => p.edu, sex: (p) => p.sex,
  housing: (p) => (p.housing === "parents" ? null : p.housing === "owner" ? "owner" : "renter"),
  urban: (p) => (p.urban.includes("urban") ? "city" : p.urban === "moderate" ? null : "country"), vote: (p) => BLOC(p.vote),
};
/** Support per group; groups under 8 people are left out because they say nothing. */
export function breakdown(answers, panel) {
  const by = new Map(panel.map((p) => [p.id, p])), out = [];
  for (const [dim, f] of Object.entries(DIMS)) {
    const g = {};
    for (const a of answers) { const k = f(by.get(a.id)); if (k) (g[k] ??= []).push(a); }
    for (const [k, v] of Object.entries(g)) if (v.length >= 8) out.push({ dim, group: k, n: v.length, for: mean(v.map((a) => a.for)), against: mean(v.map((a) => a.against)) });
  }
  return out;
}
