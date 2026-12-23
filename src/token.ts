import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { LoginRequired, ShopError } from "./errors.js";

const DATA_DIR = join(homedir(), ".greendostavka-mcp");
export const TOKEN_FILE = join(DATA_DIR, "session");

/**
 * The session is a Cookie header: `name=value; name=value`. Refuse anything
 * that could add a header or another cookie.
 */
const isValid = (session: string) => /^[\w.-]+=[\w.%+/=-]+(; [\w.-]+=[\w.%+/=-]+)*$/.test(session);

/** Read on every call, so a new login works without a restart. */
export function readToken(file = TOKEN_FILE): string | undefined {
  let session: string;
  try {
    session = readFileSync(file, "utf8").trim();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw e;
  }
  if (session && !isValid(session)) throw new LoginRequired();
  return session || undefined;
}

export function saveToken(session: string, file = TOKEN_FILE) {
  if (!isValid(session)) throw new ShopError("Сайт выдал сессию в неизвестном формате. Возможно, сайт изменился.");
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  // A new file replaces the old one, so loose permissions are not inherited.
  const fresh = `${file}.${process.pid}.new`;
  writeFileSync(fresh, session, { mode: 0o600 });
  renameSync(fresh, file);
}
