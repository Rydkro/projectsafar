// The free Cloudflare address must pass requests on unchanged, except for the caller's address
import assert from "node:assert";
import worker from "../cloudflare/worker.js";
let sent;
const env = { API: { fetch: async (r) => ((sent = r), new Response("ok")) } };
await worker.fetch(
  new Request("https://app.example.workers.dev/api/action?a=1", {
    method: "POST",
    body: "{}",
    headers: {
      authorization: "Bearer x",
      "cf-connecting-ip": "2.2.2.2",
      "x-forwarded-for": "1.1.1.1",
    },
  }),
  env,
);
assert.equal(sent.url, "http://api:8787/api/action?a=1");
assert.equal(sent.method, "POST");
assert.equal(await sent.text(), "{}");
assert.equal(sent.headers.get("authorization"), "Bearer x");
assert.equal(sent.headers.get("x-forwarded-for"), "2.2.2.2");
console.log("Cloudflare address passed");
