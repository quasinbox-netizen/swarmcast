// Who may use the paid AI functions. Both must be set in Vercel: ANTHROPIC_API_KEY and SWARMCAST_ACCESS_CODE (at least 12 characters).
// Without the access code the AI stays off, so a visitor can never spend the owner's money.
import { createHash, timingSafeEqual } from "node:crypto";

const ALLOWED = [/^https:\/\/swarmcast(-[a-z0-9-]+)?\.vercel\.app$/, /^https:\/\/(www\.)?quasipi\.tech$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const code = () => process.env.SWARMCAST_ACCESS_CODE || "";
export const aiEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY) && code().length >= 12;
const h = (s) => createHash("sha256").update(String(s)).digest();
export const codeOk = (req) => aiEnabled() && timingSafeEqual(h(req.headers["x-access-code"] || ""), h(code()));

const bad = new Map(); // ip -> [timestamps of wrong codes]; best effort, per instance
/** Handles CORS, method, on/off, origin and access code. Returns true when the request was already answered. */
export function guard(req, res, info = {}) {
  const origin = req.headers.origin || "", ok = !origin || ALLOWED.some((r) => r.test(origin));
  if (origin && ok) { res.setHeader("Access-Control-Allow-Origin", origin); res.setHeader("Vary", "Origin"); }
  res.setHeader("Cache-Control", "no-store");
  const end = (s, b) => { res.status(s).json(b); return true; };
  if (req.method === "OPTIONS") { res.setHeader("Access-Control-Allow-Methods", "GET, POST"); res.setHeader("Access-Control-Allow-Headers", "content-type, x-access-code"); res.status(204).end(); return true; }
  if (req.method === "GET") return end(200, { enabled: aiEnabled(), ...info });
  if (req.method !== "POST") return end(405, { error: "method" });
  if (!aiEnabled()) return end(503, { error: "ai-off" });
  if (!ok) return end(403, { error: "origin" });
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown", now = Date.now();
  const tries = (bad.get(ip) || []).filter((t) => now - t < 600e3);
  if (tries.length >= 10) return end(429, { error: "rate" });
  if (!codeOk(req)) { tries.push(now); if (bad.size > 5000) bad.clear(); bad.set(ip, tries); return end(401, { error: "code" }); }
  return false;
}
export function body(req) { let b = req.body; if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = null; } } return b && typeof b === "object" ? b : null; }
