// A stand-in for the Claude Messages API: free, deterministic, meaningless numbers. Special words in the proposal trigger failures.
import http from "node:http";
export async function startFake() {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let s = ""; req.on("data", (c) => (s += c)).on("end", async () => {
      const b = JSON.parse(s), txt = typeof b.messages[0].content === "string" ? b.messages[0].content : ""; seen.push({ body: b, beta: req.headers["anthropic-beta"] });
      const send = (o, code = 200) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
      if (/FAKE_401/.test(txt)) return send({ type: "error", error: { type: "authentication_error", message: "bad key" } }, 401);
      let stop = /FAKE_REFUSE/.test(txt) ? "refusal" : "end_turn", out;
      if (/<respondents>/.test(txt)) {
        let ids = [...txt.matchAll(/^#(\d+): (.*)$/gm)].map((m) => ({ id: +m[1], young: +m[2].match(/, (\d+);/)[1] < 40, html: /FAKE_HTML/.test(txt) }));
        if (/FAKE_DROP/.test(txt) && ids.length === 10) ids = ids.slice(0, 7);
        out = { answers: ids.map((o) => ({ id: o.id, for: o.young ? 62 : 38, neutral: 15, against: o.young ? 23 : 47, reason: o.html ? '<img src=x onerror="window.__xss=1">' : `Test answer of person ${o.id}`, change: "A test change" })) };
      } else {
        const ids = [...txt.matchAll(/^#(\d+) \[(\w+)\]/gm)].map((m) => [+m[1], m[2]]), of = (l) => ids.filter((i) => i[1] === l).map((i) => i[0]);
        out = { summary: "TEST DATA from the fake AI. This is not an opinion.", objections: [{ title: "Test objection", detail: "Invented by the fake AI.", ids: [...of("against"), 9999] }], reasons_for: [{ title: "Test benefit", detail: "Invented by the fake AI.", ids: of("for") }], improvements: [{ change: "Test change", why: "Invented by the fake AI.", ids: of("against").slice(0, 5) }], missing_info: ["Test question"] };
      }
      await new Promise((r) => setTimeout(r, 120));
      send({ id: "msg_fake", type: "message", role: "assistant", model: "fake-ai-test", content: b.output_config?.format ? [{ type: "text", text: JSON.stringify(out) }] : [{ type: "text", text: "Fake words." }], stop_reason: stop, stop_sequence: null, usage: { input_tokens: 1500, output_tokens: 2000 } });
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${srv.address().port}`, seen, close: () => srv.close() };
}
