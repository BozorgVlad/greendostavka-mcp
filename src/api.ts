import { LoginRequired, ShopError, SiteChanged, Unreachable } from "./errors.js";
import { readToken } from "./token.js";

export const SITE = "https://green-dostavka.by";
const BASE = `${SITE}/api/v1`;

type Query = Record<string, string | number | boolean | number[] | undefined>;
interface CallOptions {
  query?: Query;
  body?: unknown;
  /** Catalog requests: sent without the session, so a stale login cannot break them. */
  guest?: boolean;
  /** Stops before the next request; a request already sent is never cut off. */
  signal?: AbortSignal | undefined;
}

/** HTTP access to the site: session, errors. Knows nothing about products. */
export class Api {
  #queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly getSession: () => string | undefined = readToken,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  /** One request at a time, to stay gentle with the site. */
  call<T>(method: string, path: string, options: CallOptions = {}): Promise<T> {
    const run = this.#queue.then(() => this.#send(method, path, options));
    this.#queue = run.catch(() => {});
    return run as Promise<T>;
  }

  async #send(method: string, path: string, { query = {}, body, guest, signal }: CallOptions): Promise<unknown> {
    if (signal?.aborted) throw new ShopError("Запрос отменён.");
    // An absolute `path` goes to another host, which must never get the session.
    const url = new URL(path, `${BASE}/`);
    if (!guest && url.origin !== SITE) throw new Error(`session for ${url.origin}`);
    const service = url.origin === SITE ? "Green доставка" : "Поиск товаров Green";
    const session = guest ? undefined : this.getSession();
    if (!guest && !session) throw new LoginRequired();
    for (const [k, v] of Object.entries(query)) {
      if (Array.isArray(v)) for (const x of v) url.searchParams.append(`${k}[]`, String(x));
      else if (v !== undefined) url.searchParams.set(k, String(v));
    }

    let res: Response;
    let text: string;
    try {
      res = await this.fetchFn(url, {
        method,
        headers: {
          Accept: "application/json",
          "User-Agent": "greendostavka-mcp/0.1 (unofficial)",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(session ? { Cookie: session } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        // A redirect elsewhere would carry the session cookie with it.
        redirect: "error",
        signal: AbortSignal.timeout(20_000),
      });
      text = await res.text();
    } catch {
      throw new Unreachable(service);
    }
    if (res.status === 401) {
      if (guest) throw new ShopError(`${service}: запрос отклонён. Попробуй позже.`, 401);
      throw new LoginRequired();
    }
    // Some writes answer with an empty body.
    if (res.ok && !text) return undefined;
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new SiteChanged(`HTTP ${res.status}`, service);
    }
    if (res.ok) return data;
    // Marked and cut: this text is written by the site, not by this server.
    const message = siteMessage(data);
    throw new ShopError(message ? `${service}, сообщение сайта: ${message.slice(0, 300)}` : `${service}: ошибка HTTP ${res.status}.`, res.status);
  }
}

/** `{"errors":[{"message":"..."}]}` or `{"errors":"..."}`. */
export function siteMessage(data: unknown): string {
  const errors = (data as { errors?: unknown } | null)?.errors;
  if (typeof errors === "string") return errors;
  if (Array.isArray(errors)) return errors.map((e) => (e as { message?: unknown })?.message).filter((m) => typeof m === "string").join("; ");
  return "";
}
