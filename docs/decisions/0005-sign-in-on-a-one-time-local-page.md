# 5. Sign in on a one-time local page

Date: 2026-12-23 · Status: accepted

## Context

The separate browser window ([4](0004-sign-in-in-a-separate-browser-window.md)) did not show a sign-in form, and the user wanted to stay in the usual browser.

## Decision

The server opens its own page on `127.0.0.1` in the user's browser. The user types the number and the SMS code there, and the server passes them to Green. The login is saved only after Green accepts it.

- The address has a random part, the page lives 10 minutes, and requests from other sites are refused.
- One page allows five SMS and five code attempts.

## Why

- Signing in takes two simple requests, so no controlled browser is needed.
- The agent sees neither the number, nor the code, nor the login.
- After five wrong codes the login ends, so that the next call opens a fresh page and does not return to a locked one.

## Consequences

- The user types an SMS code on a page that is not the store's. The page looks similar but says that it is unofficial.
- If Green changes how it signs users in, the page stops working. There is no second way.
- The limits are per page: a new login starts the count again, and there is no pause between SMS.
- Code attempts are counted but not checked before a request. Requests sent in parallel can exceed five. The risk was judged small, because it takes access to the page on the user's computer. beldostavki-mcp checks this.
