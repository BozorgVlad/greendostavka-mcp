# 12. Warn about the cart kept in the browser

Date: 2026-12-23 · Status: accepted

## Context

The site keeps its own copy of the cart in the browser. If that copy is not empty, opening the site sends it over the cart on the server. A cart filled by the agent can disappear at the moment the user comes to order.

## Decision

Return a warning with every cart update and tell the agent to pass it on. It offers two ways: open the site in a private window and sign in there, or empty the cart on the site first, fill it again and reload the page.

## Why

The server can neither see nor clear the copy in the user's browser. A warning is all it can do.

## Consequences

- The user has an extra step before checkout, and it works only if the agent repeats the warning.
- This server keeps no copy of the cart it filled, so an overwritten cart has to be put together again. beldostavki-mcp keeps earlier carts and can bring them back.
- Whether the mobile app does the same was not checked.
