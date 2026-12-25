# 2. Never place or pay for an order

Date: 2026-12-23 · Status: accepted

## Context

An agent that fills a cart could in principle go on to checkout.

## Decision

The server has no tool for checkout or payment. It ends with a filled cart and a link to the site. If the user is editing an order that is already placed, the server refuses to change that cart.

## Why

The reason was not recorded. The rule was there from the first version, as in edostavka-mcp.

## Consequences

- A mistake of the agent stays in the cart, where the user sees it before paying.
- The user has to open the site to finish, and that is where [decision 12](0012-warn-about-the-cart-in-the-browser.md) matters.
- The delivery time and the final sum are seen only on the site.
