import assert from "node:assert/strict";
import test from "node:test";
import { transcribeOnline } from "../web/online.js";

const options = {id: "example0123", source: "auto", target: "zh-TW", assemblyKey: "fake-test-key"};
const base = "https://api.assemblyai.com/v2";

function studio(t, read = () => Response.json({
  status: "completed", language_code: "en_us", speech_model_used: "assemblyai-stt-3-7",
  words: [{text: "Hello!", start: 100, end: 800}], audio_duration: 2,
})) {
  const storage = new Map();
  const calls = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {configurable:true, value:{
    getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v),
  }});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
    else delete globalThis.sessionStorage;
  });
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const method = init.method || "GET";
    const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    calls.push({url, method, body});
    if (url === base + "/transcript?limit=1") return Response.json({});
    if (url.startsWith("/api/media?")) return new Response("media", {headers: {"content-type":"video/mp4"}});
    if (url === base + "/upload") return Response.json({upload_url:"https://example.org/audio"});
    if (url === base + "/transcript") return Response.json({id:"abc"});
    if (url === base + "/transcript/abc") return read();
    if (url === "/api/online") return Response.json({cues:[{orig:body.words[0].t, trans:"你好"}]});
    throw new Error("Unexpected request: " + url);
  });
  return {calls, storage, start: args => transcribeOnline({...options, ...args}, () => {})};
}

test("hosted transcription uses the same model preferences and reports the actual model", async t => {
  const {start, calls} = studio(t);
  const result = await start();
  const submit = calls.find(c => c.url === base + "/transcript");
  assert.deepEqual(submit.body.speech_models, ["assemblyai-stt-3-7", "universal-2"]);
  assert.equal(submit.body.disfluencies, false);
  assert.equal(submit.body.language_detection, true);
  assert.equal(submit.body.language_code, undefined);
  assert.equal(result.data.speech_model_used, "assemblyai-stt-3-7");
});

test("temporary polling outages never cause another upload or paid submission", async t => {
  const replies = [new Response("", {status:503}), Response.json({
    status:"completed", language_code:"ko", speech_model_used:"universal-2",
    words:[{text:"안녕",start:0,end:500}],
  })];
  const {start, calls, storage} = studio(t, () => replies.shift());
  t.mock.method(globalThis, "setTimeout", callback => queueMicrotask(callback));
  const {data} = await start({source:"ko"});
  assert.equal(data.speech_model_used, "universal-2");
  assert.equal(data.lang.detected, "ko");
  const submits = calls.filter(c => c.url === base + "/transcript");
  assert.equal(submits.length, 1);
  assert.equal(submits[0].body.language_code, "ko");
  assert.equal(submits[0].body.language_detection, undefined);
  assert.equal(calls.filter(c => c.url === base + "/upload").length, 1);
  assert.ok(!JSON.stringify([...storage]).includes(options.assemblyKey));
});

test("storage unavailable after submission still allows completion and retranslation in this page", async t => {
  const {start, calls} = studio(t);
  sessionStorage.setItem = () => { throw new Error("Storage blocked"); };
  const video = {id:"storage0001"};
  await start(video);
  const result = await start({...video, target:"zh-CN"});
  assert.equal(result.data.lang.target, "zh-CN");
  assert.equal(calls.filter(c => c.url === base + "/transcript").length, 1);
});

test("an expired job requires explicit resubmission and does not trap the next attempt", async t => {
  const {start, calls, storage} = studio(t, () => new Response("", {status:404}));
  storage.set("tt.online.example0123", JSON.stringify({transcript_auto:"abc", transcript_ja:"keep"}));
  await assert.rejects(start(), /找不到原轉錄任務/);
  assert.equal(calls.filter(c => c.method === "POST").length, 0);
  assert.deepEqual(JSON.parse(storage.get("tt.online.example0123")), {transcript_ja:"keep"});
});

test("an invalid submission does not begin polling or save an empty job", async t => {
  const {start, calls, storage} = studio(t);
  const request = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (url, init) =>
    url === base + "/transcript" ? Response.json({}) : request(url, init));
  await assert.rejects(start(), /未回傳任務 ID/);
  assert.equal(storage.size, 0);
  assert.equal(calls.some(c => c.url.includes("/transcript/")), false);
});
