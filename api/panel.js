// AI opinion panel. GET -> {enabled, model}. POST (with x-access-code):
//   {kind:"check"}                                               -> {ok}
//   {kind:"chunk", idea, context, lang, size, seed, chunk}       -> ten respondents' answers
//   {kind:"report", idea, context, lang, answers:[...]}          -> why people think so
// The browser runs the chunks in parallel, so each call stays short. The panel is rebuilt here from size+seed: profiles never come from the browser.
import Anthropic from "@anthropic-ai/sdk";
import { AskError, askPeople, askReport, MODEL } from "../lib/ask.js";
import { body, guard } from "../lib/guard.js";
import { buildPanel, CHUNK, SIZES } from "../lib/panel.js";

const str = (v, n) => String(v ?? "").replace(/[\u0000-\u0009\u000b-\u001f]/g, " ").trim().slice(0, n);

export default async function handler(req, res) {
  if (guard(req, res, { model: MODEL })) return;
  const b = body(req), idea = str(b?.idea, 600), context = str(b?.context, 1500), lang = ["pl", "nl"].includes(b?.lang) ? b.lang : "en";
  if (b?.kind === "check") return res.status(200).json({ ok: true });
  if (idea.length < 10) return res.status(400).json({ error: "input" });
  const client = new Anthropic({ timeout: 100_000, maxRetries: 1 });
  try {
    if (b.kind === "chunk") {
      const size = Number(b.size), seed = Number(b.seed), k = Number(b.chunk);
      if (!SIZES.includes(size) || !Number.isInteger(seed) || seed < 0 || seed > 1e9 || !Number.isInteger(k) || k < 0 || k >= size / CHUNK) return res.status(400).json({ error: "input" });
      const people = buildPanel(size, seed).slice(k * CHUNK, (k + 1) * CHUNK);
      return res.status(200).json(await askPeople(client, { people, idea, context, lang }));
    }
    if (b.kind === "report") {
      const seen = new Set(), answers = (Array.isArray(b.answers) ? b.answers : []).slice(0, 200)
        .map((a) => ({ id: Number(a?.id), lean: ["for", "against"].includes(a?.lean) ? a.lean : "neutral", reason: str(a?.reason, 240), change: str(a?.change, 180) }))
        .filter((a) => Number.isInteger(a.id) && a.reason && !seen.has(a.id) && seen.add(a.id));
      if (answers.length < 10) return res.status(400).json({ error: "input" });
      return res.status(200).json(await askReport(client, { answers, idea, context, lang }));
    }
    return res.status(400).json({ error: "input" });
  } catch (e) {
    if (e instanceof AskError) return res.status(e.code === "refusal" ? 422 : 502).json({ error: e.code, usd: e.usd });
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return res.status(503).json({ error: "ai-key" });
    if (e instanceof Anthropic.RateLimitError) return res.status(429).json({ error: "upstream-rate" });
    if (e instanceof Anthropic.APIError) { console.error("panel upstream", e.status, e.message); return res.status(502).json({ error: "upstream", status: e.status }); }
    console.error("panel", e); return res.status(500).json({ error: "server" });
  }
}
