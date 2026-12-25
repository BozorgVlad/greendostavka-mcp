# 6. Keep only the Authorization cookie

Date: 2026-12-23 · Status: accepted

## Context

After a login the site sets cookies. The server has to keep something to stay signed in.

## Decision

- Save only the cookie named `Authorization`, in `~/.greendostavka-mcp/session`.
- Send it only to green-dostavka.by, and refuse redirects.
- Request the catalog and the search without it.

## Why

- The live login showed that this one cookie is enough. Others are not needed and may not fit the format the server checks before it puts the value into a header.
- A request without the login cannot leak it, and an expired login cannot break the search.

## Consequences

- The file gives full access to the account and is not encrypted. It has to be guarded like a password.
- If the site renames the cookie or starts to need another one, signing in fails with a message that the site may have changed.
