import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import POP from "../lib/nl-population.js";
import { aggregate, breakdown, buildPanel, cleanAnswers, describe, quota } from "../lib/panel.js";
import { score } from "../eval/score.mjs";
import { startFake } from "./fake-ai.mjs";

let fake, panel, agent;
const CODE = "a-long-test-code";
before(async () => {
  fake = await startFake();
  Object.assign(process.env, { ANTHROPIC_BASE_URL: fake.url, ANTHROPIC_API_KEY: "fake", SWARMCAST_ACCESS_CODE: CODE });
  delete process.env.SWARMCAST_PANEL_MODEL;
  panel = (await import("../api/panel.js")).default; agent = (await import("../api/agent.js")).default;
});
after(() => fake.close());
async function hit(h, body, { method = "POST", headers = {} } = {}) {
  const out = { headers: {} }, res = { setHeader: (k, v) => (out.headers[k.toLowerCase()] = v), status: (c) => ((out.status = c), res), json: (o) => ((out.json = o), res), end: () => res };
  await h({ method, headers: { "x-access-code": CODE, "x-forwarded-for": "ip" + Math.random(), ...headers }, body }, res); return out;
}
const chunk = { kind: "chunk", idea: "Free buses for everyone", size: 50, seed: 5, chunk: 0, lang: "pl" };

test("quota keeps the total and the shares", () => { const q = quota({ a: 0.5, b: 0.3, c: 0.2 }, 7); assert.equal(q.length, 7); assert.equal(q.filter((x) => x === "a").length, 4); });
test("panel matches official shares within one or two people, and is reproducible", () => {
  const p = buildPanel(200, 3); assert.equal(p.length, 200); assert.deepEqual(p, buildPanel(200, 3)); assert.notDeepEqual(p, buildPanel(200, 4));
  const sh = (f) => p.filter(f).length / 200, joint = (i, k) => Object.entries(POP.joint).filter(([c]) => c.split("|")[i] === k).reduce((s, [, v]) => s + v, 0);
  for (const e of ["low", "mid", "high"]) assert.ok(Math.abs(sh((x) => x.edu === e) - joint(2, e)) < 0.04, e);
  for (const [k, v] of Object.entries(POP.vote)) assert.ok(Math.abs(sh((x) => x.vote === k) - v) <= 0.005 + 1e-9, k);
  for (const x of p) { assert.ok(x.age >= 18 && x.age <= 89); assert.ok(!describe(x).includes("undefined")); }
});
test("answers: unknown ids, duplicates and broken numbers are dropped, shares sum to 1", () => {
  const a = cleanAnswers([{ id: 1, for: 60, neutral: 20, against: 21, reason: "x" }, { id: 1, for: 1, neutral: 1, against: 98 }, { id: 99, for: 50, neutral: 0, against: 50 }, { id: 2, for: -5, neutral: 50, against: 55 }, { id: 3, for: 0, neutral: 0, against: 0 }], buildPanel(10, 1));
  assert.equal(a.length, 1); assert.ok(Math.abs(a[0].for + a[0].neutral + a[0].against - 1) < 1e-9); assert.deepEqual(cleanAnswers(null, []), []);
});
test("aggregate gives the mean and a range close to that of a survey of the same size", () => {
  const s = aggregate(buildPanel(100, 1).map((p) => ({ id: p.id, for: 0.5, neutral: 0.2, against: 0.3 })));
  assert.ok(Math.abs(s.for - 0.5) < 1e-9); assert.ok(s.hi - s.lo > 0.13 && s.hi - s.lo < 0.2, `${s.lo}-${s.hi}`);
});
test("groups under 8 people are hidden", () => { const p = buildPanel(50, 2); for (const g of breakdown(p.map((x) => ({ id: x.id, for: 0.5, neutral: 0, against: 0.5 })), p)) assert.ok(g.n >= 8); });

test("chunk: ten Dutch adults answer, request shape is right", async () => {
  fake.seen.length = 0; const r = await hit(panel, { ...chunk, chunk: 4 });
  assert.equal(r.status, 200); assert.deepEqual(r.json.answers.map((a) => a.id), [41, 42, 43, 44, 45, 46, 47, 48, 49, 50]); assert.ok(r.json.usd >= 0);
  const { body: b, beta } = fake.seen[0]; assert.equal(b.model, "claude-opus-5-5"); assert.equal(b.fallbacks, "default"); assert.match(beta, /server-side-fallback/);
  assert.equal(b.output_config.format.type, "json_schema"); assert.equal(b.output_config.effort, "medium"); assert.match(b.messages[0].content, /in Polish/); assert.ok(!("temperature" in b));
});
test("people the first reply left out are asked once more", async () => { fake.seen.length = 0; const r = await hit(panel, { ...chunk, idea: "FAKE_DROP free buses" }); assert.equal(r.json.answers.length, 10); assert.equal(fake.seen.length, 2); });
test("refusal, bad key and bad input give clear errors", async () => {
  assert.equal((await hit(panel, { ...chunk, idea: "FAKE_REFUSE free buses" })).status, 422); assert.deepEqual((await hit(panel, { ...chunk, idea: "FAKE_401 free buses" })).json, { error: "ai-key" });
  for (const bad of [{ idea: "x" }, { size: 5000 }, { chunk: 5 }, { chunk: -1 }, { seed: "a" }, { kind: "zzz" }]) assert.equal((await hit(panel, { ...chunk, ...bad })).status, 400, JSON.stringify(bad));
  assert.equal((await hit(panel, "{broken")).status, 400);
});
test("report keeps only real respondent ids", async () => {
  const answers = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, lean: i < 5 ? "for" : "against", reason: "r", change: "c" })), r = await hit(panel, { kind: "report", idea: chunk.idea, answers });
  assert.equal(r.status, 200); assert.deepEqual(r.json.report.objections[0].ids, [6, 7, 8, 9, 10, 11, 12]);
});
test("nobody spends money without the access code", async () => {
  fake.seen.length = 0;
  for (const h of [panel, agent]) {
    assert.equal((await hit(h, chunk, { headers: { "x-access-code": "" } })).status, 401); assert.equal((await hit(h, chunk, { headers: { "x-access-code": "wrong" } })).status, 401);
    assert.equal((await hit(h, chunk, { headers: { origin: "https://evil.example" } })).status, 403);
    for (const c of ["", "short"]) { process.env.SWARMCAST_ACCESS_CODE = c; assert.equal((await hit(h, chunk, { headers: { "x-access-code": c } })).status, 503); assert.equal((await hit(h, null, { method: "GET" })).json.enabled, false); }
    process.env.SWARMCAST_ACCESS_CODE = CODE; assert.equal((await hit(h, null, { method: "GET" })).json.enabled, true);
  }
  let last; for (let i = 0; i < 11; i++) last = await hit(panel, chunk, { headers: { "x-access-code": "guess", "x-forwarded-for": "9.9.9.9" } }); assert.equal(last.status, 429);
  assert.equal(fake.seen.length, 0);
});
test("old AI voices still work with the code", async () => { const r = await hit(agent, { kind: "interview", idea: "Free buses", question: "Why?", persona: { name: "Ava" }, crowd: {} }); assert.equal(r.status, 200); assert.equal(r.json.text, "Fake words."); });
test("score: the gate passes only a complete run that beats every simple alternative", () => {
  const items = [20, 40, 60, 80].map((v, i) => ({ id: "q" + i, for: v, against: null })), near = Object.fromEntries(items.map((i) => [i.id, { for: i.for + 3 }])), old = { q0: 50, q1: 50, q2: 50, q3: 50 };
  assert.equal(score(items, near, old).mae, 3); assert.equal(score(items, near, old).passed, true);
  assert.equal(score(items, Object.fromEntries(items.map((i) => [i.id, { for: 50 }])), old).passed, false); delete near.q3; assert.equal(score(items, near, old).passed, false);
});
