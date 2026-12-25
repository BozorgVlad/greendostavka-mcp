# 9. Use saved addresses only, and the store of their zone

Date: 2026-12-23 · Status: accepted

## Context

Prices and stock depend on the store. A saved address carries a store number, but the site does not rely on it. What matters is the right store, not a way to enter addresses.

## Decision

- The agent can only switch between addresses the user saved on the site. New ones are entered there.
- For delivery, take the store from the zone around the address (`zones/by-geo`), as the site does. If there is no zone, use the store saved with the address. For pickup, use the pickup store.
- If the zone cannot be read, stop with an error.
- Without an address, search shows the default store with a note, and the cart cannot be changed.

## Why

- Zones change, while saved addresses keep the old store.
- A quiet switch to another store would show wrong prices and stock.
- [Adding addresses](0008-add-new-addresses-through-openstreetmap.md) was not needed: that is the user's job, on the site.

## Consequences

- A new user has to open the site once to add an address.
- Most calls need one or two more requests, for the profile and the zone.
- Switching to a different address was not tried on the live site, only choosing the current one again.
