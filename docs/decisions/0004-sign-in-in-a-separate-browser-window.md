# 4. Sign in in a separate browser window

Date: 2026-12-23 · Status: replaced by [5](0005-sign-in-on-a-one-time-local-page.md)

## Context

The cart and past purchases need a login by phone number and SMS code. The agent must not see either.

## Decision

Open Chrome or Edge with a temporary profile on the store's site, let the user sign in there, and take the login cookie from that window. This is how edostavka-mcp did it.

## Why

The code for it already existed.

## Consequences

- Green has no sign-in page to open. The form is a dialog behind a button in the header.
- Pressing that button automatically did not work reliably, and the user was left with a page without a form.
- The window had an empty profile instead of the browser the user already works in.
