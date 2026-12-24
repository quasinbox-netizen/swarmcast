// Accuracy test on real surveys. COSTS MONEY, so without --yes it only prints the plan and the estimate.
//   node eval/run.mjs                                   plan and estimate, free
//   node eval/run.mjs --yes [--max-usd 10] [--size 50] [--model claude-haiku-5-5] [--effort medium] [--only id,id] [--publish]
// --publish writes lib/accuracy.js (what the page shows), only after a complete run with the model the page uses.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { AskError, askPeople, EFFORT, MODEL, PRICES } from "../lib/ask.js";
import { aggregate, buildPanel, CHUNK } from "../lib/panel.js";
import { score } from "./score.mjs";

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i < 0 ? d : process.argv[i + 1]; }, has = (k) => process.argv.includes("--" + k);
const CUTOFF = { "claude-opus-5-5": "2026-06-30", "claude-haiku-5-5": "2026-06-30", "claude-fable-5-2": "2026-06-30", "claude-opus-5-6": "2026-10-31", "claude-sonnet-5-6": "2026-10-31" };
const model = arg("model", MODEL), effort = arg("effort", EFFORT), size = Number(arg("size", 50)), cap = Number(arg("max-usd", 10)), only = arg("only", "")?.split(",").filter(Boolean);
if (!PRICES[model] || !(size >= 10) || size % CHUNK || !(cap > 0)) { console.error("bad --model, --size or --max-usd"); process.exit(1); }
const json = async (f) => JSON.parse(await readFile(new URL(f, import.meta.url), "utf8"));
const all = (await json("items.json")).items, old = await json("old-engine.json").catch(() => ({}));
const clean = all.filter((i) => i.field > (CUTOFF[model] || "9999")), items = only.length ? clean.filter((i) => only.includes(i.id)) : clean;
const calls = items.length * (size / CHUNK), est = calls * (2300 * PRICES[model][0] + 800 * PRICES[model][1]) / 1e6;
console.log(`${model}, effort ${effort}: ${items.length} questions newer than the model's knowledge x ${size} respondents = ${calls} calls, roughly $${est.toFixed(2)} (estimate). Hard stop at $${cap}.`);
if (!has("yes")) { console.log("Nothing was sent. Add --yes to run it."); process.exit(0); }
if (!items.length) process.exit(1);

const client = new Anthropic({ maxRetries: 4 }), pred = {}, answers = Object.fromEntries(items.map((i) => [i.id, []])), jobs = [];
items.forEach((i, n) => { const p = buildPanel(size, 100 + n); for (let k = 0; k < p.length; k += CHUNK) jobs.push({ i, people: p.slice(k, k + CHUNK) }); });
let usd = 0, done = 0, stopped = false;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (jobs.length && !stopped) {
    if (usd >= cap) { stopped = true; console.log(`Stopped at the limit: $${usd.toFixed(2)}`); break; }
    const j = jobs.shift();
    try { const r = await askPeople(client, { people: j.people, idea: j.i.idea, context: j.i.context, model, effort }); usd += r.usd; answers[j.i.id].push(...r.answers); if (++done % 10 === 0) console.log(`${done} calls done, $${usd.toFixed(2)} so far`); }
    catch (e) { if (e instanceof AskError) { usd += e.usd || 0; j.tries = (j.tries || 0) + 1; console.log(j.i.id, e.code, j.tries < 3 ? "- trying again" : "- given up"); if (j.tries < 3) jobs.push(j); } else { stopped = true; console.error(e.message); } }
  }
}));
for (const i of items) if (answers[i.id].length >= size * 0.9) { const a = aggregate(answers[i.id]); pred[i.id] = { for: a.for * 100, against: a.against * 100 }; }
console.log("\nquestion          real  panel  old");
for (const i of items) if (pred[i.id]) console.log(i.id.padEnd(16), String(i.for).padStart(5), pred[i.id].for.toFixed(0).padStart(6), String(Math.round(old[i.id] ?? NaN)).padStart(4));
if (!Object.keys(pred).length) { console.log("No complete question."); process.exit(1); }
const s = score(items, pred, old), result = { model, effort, size, date: new Date().toISOString().slice(0, 10), usd: Math.round(usd * 100) / 100, ...s };
console.log("\n", result);
const out = has("out") ? pathToFileURL(arg("out") + "/") : new URL("results/", import.meta.url);
await mkdir(out, { recursive: true });
await writeFile(new URL(`${model}-${effort}-${size}-${Date.now()}.json`, out), JSON.stringify({ ...result, pred, answers }, null, 1));
if (has("publish")) {
  if (model !== MODEL || effort !== EFFORT || s.items !== all.length) console.log("Not published: this is not a complete run with the page's model and effort.");
  else { await writeFile(new URL("../lib/accuracy.js", import.meta.url), `// Written by eval/run.mjs.\nexport default ${JSON.stringify(result)};\n`); console.log("lib/accuracy.js written."); }
}
