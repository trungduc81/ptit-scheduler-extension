const test = require("node:test");
const assert = require("node:assert/strict");
global.chrome = { runtime: { onMessage: { addListener() {} } } };
const {
  requestData, selectModels, thinkingConfigFor, buildRequestBody, readStream,
  parseGeminiJson, rankSchedulesWithGemini
} = require("../background.js");
const models = ["models/gemini-3-flash", "models/gemini-3-flash-lite"].map(name => ({
  name, supportedGenerationMethods: ["generateContent"]
}));
const ranking = { overallComment: "Hợp lý", rankedPlans: [{ id: 0, rankScore: 90, reason: "Ít di chuyển" }] };
const plans = (n) => Array.from({ length: n }, (_, id) => ({ id, off: ["CN"], days: { T2: "1-2 INT1405@HĐ" } }));
function stream(text, finishReason = "STOP") {
  const events = [
    { candidates: [{ content: { parts: [{ thought: true, text: "thinking" }] } }] },
    { candidates: [{ content: { parts: [{ text: text.slice(0, 20) }] } }] },
    { candidates: [{ finishReason, content: { parts: [{ text: text.slice(20) }] } }] }
  ];
  const bytes = new TextEncoder().encode(events.map(e => "data: " + JSON.stringify(e) + "\r\n\r\n").join(""));
  let index = 0;
  return new Response(new ReadableStream({
    pull(controller) {
      if (index === bytes.length) return controller.close();
      controller.enqueue(bytes.slice(index, index + 7)); index = Math.min(index + 7, bytes.length);
    }
  }), { headers: { "Content-Type": "text/event-stream" } });
}
test("prefers stable Flash-Lite and excludes specialized models", () => {
  assert.deepEqual(selectModels([...models, { ...models[0], name: "models/gemini-99-flash-image" }]),
    [models[1].name, models[0].name]);
});
test("picks the lowest-latency thinking setting per model family", () => {
  assert.deepEqual(thinkingConfigFor("models/gemini-2.5-flash-lite"), { thinkingBudget: 0 });
  assert.deepEqual(thinkingConfigFor("models/gemini-3.5-flash-lite"), { thinkingLevel: "minimal" });
  assert.deepEqual(thinkingConfigFor("models/gemini-3-flash-preview"), { thinkingLevel: "minimal" });
  assert.deepEqual(thinkingConfigFor("models/gemini-3.8-flash"), { thinkingLevel: "low" });
  assert.equal(thinkingConfigFor("models/gemini-2.0-flash"), null);
});
test("request body has no deprecated temperature and sends precomputed plans as-is", () => {
  const body = buildRequestBody("Nghỉ thứ 7", plans(2), { INT1405: "Phân tán" }, { thinkingLevel: "minimal" });
  assert.equal("temperature" in body.generationConfig, false);
  assert.deepEqual(body.generationConfig.thinkingConfig, { thinkingLevel: "minimal" });
  const payload = JSON.parse(body.contents[0].parts[0].text);
  assert.deepEqual(payload.plans, plans(2));
  assert.equal(payload.subjects.INT1405, "Phân tán");
});
test("reads split UTF-8 SSE, ignores thought parts, reconstructs JSON", async () => {
  assert.deepEqual(parseGeminiJson(await readStream(stream(JSON.stringify(ranking)))), ranking);
});
test("rejects MAX_TOKENS even when partial JSON is syntactically valid", async () => {
  assert.throws(() => parseGeminiJson({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: JSON.stringify(ranking) }] } }] }), /cắt/);
});
test("bounds a hung fetch and aborts it before worker header limit", async (t) => {
  let signal;
  t.mock.method(global, "fetch", async (_url, opts) => { signal = opts.signal; return new Promise(() => {}); });
  await assert.rejects(requestData("mock", {}, r => r.json(), { headersMs: 15, totalMs: 100 }), { code: "TIMEOUT" });
  assert.equal(signal.aborted, true);
});
test("bounds a response body that stalls after headers", async (t) => {
  t.mock.method(global, "fetch", async () => ({ ok: true, json: () => new Promise(() => {}) }));
  await assert.rejects(requestData("mock", {}, r => r.json(), { headersMs: 100, totalMs: 15 }), { code: "TIMEOUT" });
});
test("user cancel aborts the in-flight request immediately", async (t) => {
  let signal;
  t.mock.method(global, "fetch", async (_url, opts) => { signal = opts.signal; return new Promise(() => {}); });
  const outer = new AbortController();
  setTimeout(() => outer.abort(), 10);
  await assert.rejects(requestData("mock", {}, r => r.json(), { headersMs: 5000, totalMs: 5000 }, outer.signal), { code: "CANCELLED" });
  assert.equal(signal.aborted, true);
});
for (const [mode, switchesModel, counts] of [
  ["network", true, [24, 24]],
  ["500", true, [24, 24]],
  ["truncated", false, [24, 12]]
]) {
  test("retry after " + mode + (switchesModel ? " switches model" : " keeps fast model and halves input"), async (t) => {
    const calls = [];
    t.mock.method(global, "fetch", async (url, opts) => {
      if (url.includes("models?pageSize")) return Response.json({ models });
      const body = JSON.parse(opts.body);
      calls.push({ url, payload: JSON.parse(body.contents[0].parts[0].text) });
      assert.ok(body.generationConfig.responseSchema);
      if (calls.length === 1) {
        if (mode === "network") throw new TypeError("offline");
        if (mode === "500") return new Response("", { status: 500 });
        return stream('{"rankedPlans":[', "MAX_TOKENS");
      }
      return stream(JSON.stringify(ranking));
    });
    const result = await rankSchedulesWithGemini("mock", "", plans(24));
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url !== calls[1].url, switchesModel);
    assert.match(calls[0].url, /gemini-3-flash-lite:streamGenerateContent\?alt=sse$/);
    assert.deepEqual(calls.map(c => c.payload.plans.length), counts);
    assert.equal(result.rankedPlans[0].id, 0);
  });
}
test("HTTP 400 with thinkingConfig resends once without it", async (t) => {
  const bodies = [];
  t.mock.method(global, "fetch", async (url, opts) => {
    if (url.includes("models?pageSize")) return Response.json({ models });
    const body = JSON.parse(opts.body);
    bodies.push(body);
    if (bodies.length === 1) return new Response("", { status: 400 });
    return stream(JSON.stringify(ranking));
  });
  const result = await rankSchedulesWithGemini("mock", "", plans(3));
  assert.equal(bodies.length, 2);
  assert.ok(bodies[0].generationConfig.thinkingConfig);
  assert.equal(bodies[1].generationConfig.thinkingConfig, undefined);
  assert.equal(result.attempts, 2);
});
test("caps candidates sent to Gemini at 30", async (t) => {
  let sent;
  t.mock.method(global, "fetch", async (url, opts) => {
    if (url.includes("models?pageSize")) return Response.json({ models });
    sent = JSON.parse(JSON.parse(opts.body).contents[0].parts[0].text).plans.length;
    return stream(JSON.stringify(ranking));
  });
  await rankSchedulesWithGemini("mock", "", plans(50));
  assert.equal(sent, 30);
});
test("auth failure does not retry or hide the reason", async (t) => {
  let calls = 0;
  t.mock.method(global, "fetch", async () => { calls++; return new Response("", { status: 403 }); });
  await assert.rejects(rankSchedulesWithGemini("mock", "", [{ id: 0 }]), /403/);
  assert.equal(calls, 1);
});
test("two network failures return a bounded actionable error", async (t) => {
  let calls = 0;
  t.mock.method(global, "fetch", async (url) => {
    if (url.includes("models?pageSize")) return Response.json({ models });
    calls++; throw new TypeError("offline");
  });
  await assert.rejects(rankSchedulesWithGemini("mock", "", [{ id: 0 }]), /lỗi mạng/);
  assert.equal(calls, 2);
});
