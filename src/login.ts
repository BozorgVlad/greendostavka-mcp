import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Api, SITE, siteMessage } from "./api.js";
import { ShopError } from "./errors.js";
import { Green } from "./green.js";
import { saveToken } from "./token.js";

const LOGIN_TIMEOUT_MS = 10 * 60_000;

/**
 * Digits of a Belarusian number from any usual form, even pasted after the
 * page's own `+375`. Also runs in the page, so it must not use anything outside.
 */
export function phoneDigits(input: string): string {
  return input
    .replace(/\D/g, "")
    .replace(/^(?:375|80)?(?:375|80)/, "375")
    .replace(/^(?:3|37)?$/, "375")
    .replace(/^(?!375)/, "375")
    .slice(0, 12);
}

/** `375291234567` → `+375 29 123 45 67`, the form the site sends. Mobile codes only: the code comes by SMS. */
export function sitePhone(input: string): string | undefined {
  const m = /^375(25|29|33|44)(\d{3})(\d{2})(\d{2})$/.exec(phoneDigits(input));
  return m ? `+375 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : undefined;
}

/** Only the `Authorization` cookie: the rest are not needed and may not fit the session format. */
export function sessionFrom(setCookies: string[]): string {
  return setCookies.map((c) => c.split(";")[0]!.trim()).find((c) => /^Authorization=./.test(c)) ?? "";
}

async function auth(path: string, body: object) {
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${SITE}/api/v1/${path}`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": "greendostavka-mcp/0.1 (unofficial)" },
      body: JSON.stringify(body),
      // A redirect would carry the number and the code to another address.
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    text = await res.text();
  } catch {
    throw new ShopError("Green доставка не отвечает. Попробуй ещё раз.");
  }
  if (!res.ok) {
    let message = "";
    try {
      message = siteMessage(JSON.parse(text));
    } catch {}
    // Marked and cut: this text is written by the site.
    throw new ShopError(message ? `Сообщение сайта: ${message.slice(0, 300)}` : `Ошибка Green доставки: HTTP ${res.status}.`);
  }
  return res.headers.getSetCookie();
}

/** With its full path on Windows, which would otherwise start a cmd.exe lying in the folder the agent works in. */
export const openerFor = (url: string): [string, string[]] =>
  process.platform === "win32"
    ? [join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe"), ["/c", "start", "", url]]
    : [process.platform === "darwin" ? "open" : "xdg-open", [url]];

function openInBrowser(url: string) {
  try {
    spawn(...openerFor(url), { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  } catch {
    // The URL is also shown to the user.
  }
}

// Colours and type of green-dostavka.by, so the page feels familiar; it still says it is not the site.
const PAGE = `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Вход · Green доставка</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f7f7f7;color:#282828;font:16px/1.4 Roboto,"Segoe UI",Arial,sans-serif}
.card{width:min(400px,calc(100vw - 32px));background:#fff;border-radius:8px;padding:32px;box-shadow:0 4px 24px rgba(0,0,0,.08)}
.brand{font-weight:700;font-size:20px;color:#0da018;margin-bottom:24px}.brand span{color:#282828;font-weight:400}
h1{font:700 24px/1.2 "Roboto Slab",Roboto,serif;margin:0 0 24px}
label{display:block;font-size:14px;color:#5b5b5b;margin-bottom:6px}
input{width:100%;height:48px;padding:0 14px;border:1px solid #cacaca;border-radius:4px;font:inherit;font-size:18px;color:#282828;outline:none}
input:focus{border-color:#0da018}
button{width:100%;height:48px;margin-top:16px;border:0;border-radius:4px;background:#0da018;color:#fff;font:inherit;font-weight:500;cursor:pointer}
button:hover{filter:brightness(1.08)}button:disabled{background:#e8e8e8;color:#9f9f9f;cursor:default;filter:none}
.link{background:none;color:#0da018;height:auto;margin-top:12px;padding:0;width:auto;font-size:14px}
.note{font-size:13px;color:#9f9f9f;margin:24px 0 0}
#msg{margin:12px 0 0;font-size:14px;color:#5b5b5b}#msg:empty{display:none}#msg.err{color:#ef0000}
#code,#ok{display:none}#ok{text-align:center}#ok h1{margin:16px 0 8px}#ok p{margin:0;color:#5b5b5b}
</style>
<div class="card">
<div class="brand">Green <span>доставка</span></div>
<form id="phone"><h1>Войти в профиль</h1>
<label for="p">Мобильный телефон</label><input id="p" name="v" type="tel" value="+375 " autocomplete="tel" placeholder="+375 00 000 00 00" required autofocus>
<button disabled>Получить SMS c кодом</button></form>
<form id="code"><h1>Введите код</h1>
<label for="c">Код из SMS на номер <b id="to"></b></label><input id="c" name="v" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required>
<button disabled>Войти</button><button type="button" class="link" id="back">Изменить номер</button></form>
<div id="ok"><svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="32" fill="#0da018"/><path d="M19 33l9 9 17-19" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg><h1>Вход выполнен</h1><p>Можно закрыть вкладку и вернуться к ассистенту.</p></div>
<p id="msg"></p>
<p class="note">Неофициальный вход greendostavka-mcp. Номер и код уходят только на green-dostavka.by, ассистент их не видит.</p>
</div>
<script>
const $ = (id) => document.getElementById(id), msg = $("msg");
const show = (id) => { for (const x of ["phone", "code", "ok"]) $(x).style.display = x === id ? "block" : "none"; };
const say = (text, err) => { msg.textContent = text; msg.className = err ? "err" : ""; };
const digits = (v) => v.replace(/\\D/g, "");
const phoneDigits = ${phoneDigits.toString()};
$("p").oninput = (e) => {
  const d = phoneDigits(e.target.value);
  const parts = [d.slice(0, 3), d.slice(3, 5), d.slice(5, 8), d.slice(8, 10), d.slice(10, 12)].filter(Boolean);
  e.target.value = "+" + parts.join(" ");
  $("phone").querySelector("button").disabled = !/^375(25|29|33|44)\\d{7}$/.test(d);
};
$("c").oninput = (e) => { e.target.value = digits(e.target.value); $("code").querySelector("button").disabled = e.target.value.length < 3; };
$("back").onclick = () => { show("phone"); say(""); $("p").focus(); };
for (const form of [$("phone"), $("code")]) form.onsubmit = async (e) => {
  e.preventDefault();
  const button = form.querySelector("button");
  button.disabled = true; say("Подождите…");
  try {
    const r = await fetch(location.pathname + "/" + form.id, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ v: form.v.value }) });
    const { error } = await r.json();
    if (error) return say(error, true);
    say("");
    if (form.id === "phone") { $("to").textContent = form.v.value; $("c").value = ""; show("code"); $("c").focus(); }
    else { show("ok"); document.querySelector(".note").remove(); }
  } catch { say("Сервер входа не отвечает. Попроси ассистента начать вход заново.", true); }
  finally { button.disabled = false; }
};
</script>`;

/** A session that works, or undefined. */
async function workingSession(phone: string, code: string): Promise<string | undefined> {
  const session = sessionFrom(await auth("auth/verify-confirm-code/", { phoneNumber: phone, code, clientType: "web" }));
  return session && (await new Green(new Api(() => session)).signedIn()) ? session : undefined;
}

/**
 * A one-time page on 127.0.0.1, opened in the user's own browser: they type
 * the number and SMS code there, this process passes them to the site and
 * keeps only the session cookies. The model never sees the number, the code or
 * the session. `onUrl` gets the page address, to show it if no browser opened.
 */
export async function login(signal: AbortSignal, onUrl: (url: string) => void = () => {}, open = openInBrowser, save: (session: string) => void = saveToken): Promise<void> {
  const secret = randomBytes(16).toString("hex");
  let phone: string | undefined;
  let codesLeft = 5;
  let checking = 0;
  let smsLeft = 5;
  let done = (_failure?: ShopError) => {};
  const finished = new Promise<ShopError | undefined>((resolve) => (done = resolve));

  const server = createServer(async (req, res) => {
    const send = (status: number, body: string, type = "application/json") => {
      res.writeHead(status, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store", "X-Frame-Options": "DENY" });
      res.end(body);
    };
    // Other local pages cannot reach us: they would need the secret path, and a
    // JSON POST from another origin is stopped by the CORS preflight we never answer.
    // The Host check stops DNS rebinding.
    const { port } = server.address() as AddressInfo;
    if (req.headers.host !== `127.0.0.1:${port}`) return send(403, "{}");
    try {
      if (req.method === "GET" && req.url === `/${secret}`) return send(200, PAGE, "text/html");
      if (req.method !== "POST" || req.headers["content-type"] !== "application/json") return send(404, "{}");
      const v = String((await readJson(req)).v ?? "").trim();
      if (req.url === `/${secret}/phone`) {
        const p = sitePhone(v);
        if (!p) return send(200, JSON.stringify({ error: "Нужен белорусский номер: +375 XX XXX XX XX." }));
        if (smsLeft-- <= 0) return send(200, JSON.stringify({ error: "Слишком много SMS. Попроси ассистента начать вход заново." }));
        await auth("auth/login", { phoneNumber: p });
        phone = p;
        return send(200, "{}");
      }
      if (req.url === `/${secret}/code`) {
        if (!phone) return send(200, JSON.stringify({ error: "Сначала получи код." }));
        if (!/^\d{3,8}$/.test(v)) return send(200, JSON.stringify({ error: "Введи цифры кода из SMS." }));
        if (codesLeft <= 0) return send(200, JSON.stringify({ error: "Попытки закончились. Попроси ассистента начать вход заново." }));
        // Counted before the request, so parallel ones cannot slip past.
        codesLeft--;
        checking++;
        const session = await workingSession(phone, v).finally(() => checking--);
        if (!session) {
          return send(200, JSON.stringify({ error: "Сайт принял код, но не выдал сессию. Возможно, сайт изменился." }));
        }
        save(session);
        codesLeft = Infinity;
        send(200, "{}");
        return done();
      }
      send(404, "{}");
    } catch (e) {
      if (!(e instanceof ShopError)) console.error(e);
      send(200, JSON.stringify({ error: e instanceof ShopError ? e.message : "Внутренняя ошибка, подробности в логе сервера." }));
    } finally {
      // Ends this login, so that the next call opens a fresh page instead of rejoining a locked one.
      // Other codes may still be checked: one of them can be right.
      if (codesLeft <= 0 && checking === 0) done(new ShopError("Пять неудачных попыток ввести код. Вызови login ещё раз: откроется новая страница."));
    }
  });

  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/${secret}`;
    onUrl(url);
    open(url);
    const timeout = sleep(LOGIN_TIMEOUT_MS, "timeout" as const, { signal, ref: false });
    const failure = await Promise.race([finished, timeout]);
    if (failure === "timeout") throw new ShopError("Вход не выполнен за 10 минут. Вызови login ещё раз: откроется новая страница.");
    if (failure) throw failure;
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

async function readJson(req: IncomingMessage): Promise<{ v?: unknown }> {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1_000) throw new ShopError("Слишком длинный запрос.");
  }
  try {
    return JSON.parse(body) ?? {};
  } catch {
    return {};
  }
}

/** Lets short tool calls follow one long login. */
export class LoginAttempt {
  #running: Promise<unknown> | undefined;
  #failure: unknown;

  constructor(
    private readonly run: () => Promise<void>,
    // Some clients give up on a tool call after 60 seconds.
    private readonly waitMs = 30_000,
  ) {}

  get active() {
    return Boolean(this.#running || this.#failure);
  }

  /** Starts a login or joins the current one. False means it is still going on. */
  async wait(): Promise<boolean> {
    // A failure nobody has seen is reported before a new window opens.
    let failure = this.#failure;
    if (!failure) {
      // The promise carries the failure, so every waiting call learns about it.
      this.#running ??= this.run()
        .then(() => undefined, (e: unknown) => (this.#failure = e))
        .finally(() => (this.#running = undefined));
      const finished = this.#running.then((error) => ({ error }));
      const result = await Promise.race([finished, sleep(this.waitMs, undefined, { ref: false })]);
      if (!result) return false;
      failure = result.error;
    }
    this.#failure = undefined;
    if (failure) throw failure;
    return true;
  }
}
