# 1. Use the store's own web API

Date: 2026-12-23 · Status: accepted

## Context

An agent needs products, prices, past purchases and the cart of green-dostavka.by. The site is a web application that gets all of this from its own server under `/api/v1`.

## Decision

Send the same requests as the site does, from a small local server without a browser. The structure (login, session file, errors, tool set) is taken from edostavka-mcp.

## Why

- The API answers with plain JSON, and the catalog needs no login.
- Most of edostavka-mcp could be reused. Only the requests and the product logic had to be written again.

No other way of reading the store was recorded as considered.

## Consequences

- The API is internal. It can change without notice, and nobody promises support.
- An unexpected answer is reported as "the site may have changed", never as an empty result.
- Requests go one at a time and carry an honest `User-Agent`. This is gentle with the site but slow for long lists.
