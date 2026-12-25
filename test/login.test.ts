import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { LoginRequired } from "../src/errors.js";
import { login, LoginAttempt, openerFor, phoneDigits, sessionFrom, sitePhone } from "../src/login.js";
import { readToken, saveToken } from "../src/token.js";

// LoginAttempt never keeps the process alive by itself; here nothing else does.
const keepAlive = setInterval(() => {}, 1_000);
after(() => clearInterval(keepAlive));

test("the page is opened by a program with a full path, not by one from the current folder", { skip: process.platform !== "win32" }, () => {
  const [program, args] = openerFor("http://127.0.0.1:1/x");
  assert.match(program, /^[A-Z]:\\.*\\System32\\cmd\.exe$/i);
  assert.equal(args.at(-1), "http://127.0.0.1:1/x");
});

test("phone numbers are sent in the form the site uses", () => {
  assert.equal(sitePhone("+375 (29) 123-45-67"), "+375 29 123 45 67");
  assert.equal(sitePhone("80291234567"), "+375 29 123 45 67");
  assert.equal(sitePhone("+7 999 123 45 67"), undefined);
  assert.equal(sitePhone("+375 29 123 45"), undefined);
  // Pasted or typed after the "+375 " already in the field.
  assert.equal(sitePhone("+375 +375291234567"), "+375 29 123 45 67");
  assert.equal(sitePhone("+375 80291234567"), "+375 29 123 45 67");
  assert.equal(sitePhone("+375 80 291 23 45"), undefined);
  // Typing and deleting inside the prefix must not grow it.
  assert.deepEqual(["", "37", "+375 2", "80", "29"].map(phoneDigits), ["375", "375", "3752", "375", "37529"]);
});

test("only the Authorization cookie is kept", () => {
  assert.equal(sessionFrom(["x=1|2; Secure", "Authorization=a.b-c; Path=/; HttpOnly"]), "Authorization=a.b-c");
  assert.equal(sessionFrom(["x=1"]), "");
});

test("the login page answers only on its secret path, from its own host, to JSON", { timeout: 10_000 }, async () => {
  const stop = new AbortController();
  let url = "";
  let opened = "";
  const running = login(stop.signal, (u) => (url = u), (u) => (opened = u)).catch((e: Error) => e.name);
  while (!url) await new Promise((r) => setTimeout(r, 10));
  assert.equal(opened, url);
  const post = (path: string, v: string, type = "application/json") =>
    fetch(url + path, { method: "POST", headers: { "Content-Type": type }, body: JSON.stringify({ v }) });
  try {
    assert.match(await (await fetch(url)).text(), /Получить SMS/);
    assert.equal((await fetch(url.replace(/[0-9a-f]+$/, "nope"))).status, 404);
    assert.equal((await post("/phone", "+375291234567", "text/plain")).status, 404);
    assert.match(await (await post("/phone", "12345")).text(), /белорусский номер/);
    assert.match(await (await post("/code", "1234")).text(), /Сначала получи код/);
    // DNS rebinding: a foreign name pointing at 127.0.0.1.
    const port = new URL(url).port;
    const { request } = await import("node:http");
    const status = await new Promise<number>((resolve) =>
      request({ host: "127.0.0.1", port, path: new URL(url).pathname, headers: { Host: `evil.example:${port}` } }, (res) => resolve(res.statusCode!)).end(),
    );
    assert.equal(status, 403);
  } finally {
    stop.abort();
  }
  assert.equal(await running, "AbortError");
});

/** Runs a login against a fake site; requests to the local page stay real. Never saves to the home folder. */
async function withFakeSite(work: (post: (path: string, v: string) => Promise<any>, state: { saved: string[]; sms: number; codes: number; result: Promise<unknown>; html: string }) => Promise<void>) {
  const real = globalThis.fetch;
  const state = { saved: [] as string[], sms: 0, codes: 0, result: Promise.resolve() as Promise<unknown>, html: "" };
  globalThis.fetch = (async (input: any, init: any) => {
    const url = String(input);
    if (url.startsWith("http://127.0.0.1")) return real(input, init);
    if (url.endsWith("auth/login")) {
      assert.equal(init.redirect, "error");
      assert.deepEqual(JSON.parse(init.body), { phoneNumber: "+375 29 123 45 67" });
      state.sms++;
      return new Response("{}");
    }
    if (url.endsWith("auth/verify-confirm-code/")) {
      state.codes++;
      // Wrong codes are refused at once, the right one takes a while.
      if (JSON.parse(init.body).code === "1234") await new Promise((r) => setTimeout(r, 50));
      return JSON.parse(init.body).code === "1234"
        ? new Response("{}", { headers: { "set-cookie": "Authorization=good; HttpOnly" } })
        : new Response(JSON.stringify({ errors: [{ message: "WRONG" }] }), { status: 400 });
    }
    assert.ok(url.endsWith("users/me"));
    return init.headers.Cookie === "Authorization=good" ? new Response("{}") : new Response("{}", { status: 401 });
  }) as typeof fetch;
  const stop = new AbortController();
  try {
    let url = "";
    state.result = login(stop.signal, (u) => (url = u), () => {}, (s) => state.saved.push(s)).then(() => "ok", (e: Error) => e.message);
    while (!url) await new Promise((r) => setTimeout(r, 10));
    state.html = await (await real(url)).text();
    const post = async (path: string, v: string) => (await real(url + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ v }) })).json();
    await work(post, state);
  } finally {
    stop.abort();
    globalThis.fetch = real;
  }
}

test("a full login saves the session only after the site accepts the code", { timeout: 10_000 }, () =>
  withFakeSite(async (post, state) => {
    assert.match(state.html, /const phoneDigits = function phoneDigits/);
    assert.deepEqual(await post("/phone", "+375 29 123 45 67"), {});
    assert.match((await post("/code", "9999")).error, /WRONG/);
    assert.deepEqual(state.saved, []);
    assert.deepEqual(await post("/code", "1234"), {});
    assert.deepEqual(state.saved, ["Authorization=good"]);
    assert.equal(await state.result, "ok");
  }));

test("five wrong codes end the login, so the next one opens a fresh page", { timeout: 10_000 }, () =>
  withFakeSite(async (post, state) => {
    await post("/phone", "+375291234567");
    for (let i = 0; i < 5; i++) assert.match((await post("/code", "9999")).error, /WRONG/);
    assert.match(String(await state.result), /откроется новая страница/);
    assert.deepEqual(state.saved, []);
  }));

test("codes sent at the same time cannot exceed the limit of five, and the right one among them counts", { timeout: 10_000 }, () =>
  withFakeSite(async (post, state) => {
    await post("/phone", "+375291234567");
    await Promise.allSettled(["1234", ...Array.from({ length: 11 }, () => "9999")].map((code) => post("/code", code)));
    assert.equal(state.codes, 5);
    assert.equal(await state.result, "ok");
    assert.equal(state.saved.length, 1);
  }));

test("one login page sends at most five SMS", { timeout: 10_000 }, () =>
  withFakeSite(async (post, state) => {
    for (let i = 0; i < 7; i++) await post("/phone", "+375291234567");
    assert.equal(state.sms, 5);
  }));

test("repeated calls join one login instead of opening more pages", async () => {
  let opened = 0;
  let finish = () => {};
  const attempt = new LoginAttempt(() => (opened++, new Promise((resolve) => (finish = resolve))), 20);
  assert.deepEqual(await Promise.all([attempt.wait(), attempt.wait()]), [false, false]);
  assert.equal(attempt.active, true);
  finish();
  assert.equal(await attempt.wait(), true);
  assert.equal(opened, 1);
  assert.equal(attempt.active, false);
});

test("a failed login is reported to every waiting call", async () => {
  const attempt = new LoginAttempt(async () => {
    throw new Error("closed");
  });
  const results = await Promise.allSettled([attempt.wait(), attempt.wait()]);
  assert.deepEqual(results.map((r) => r.status), ["rejected", "rejected"]);
  assert.equal(attempt.active, false);
});

test("the session file is replaced whole, and a damaged one asks to sign in", () => {
  const dir = mkdtempSync(join(tmpdir(), "greendostavka-test-"));
  try {
    const file = join(dir, "session");
    assert.equal(readToken(file), undefined);
    saveToken("Authorization=first", file);
    saveToken("Authorization=eyJ.x-y_z; other=2", file);
    assert.equal(readToken(file), "Authorization=eyJ.x-y_z; other=2");
    assert.deepEqual(readdirSync(dir), ["session"]);
    assert.throws(() => saveToken("a=1\r\nX-Evil: 1", file));
    writeFileSync(file, "a=1;b=2,c");
    assert.throws(() => readToken(file), LoginRequired);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
