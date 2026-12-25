# 8. Add new addresses through OpenStreetMap

Date: 2026-12-23 · Status: replaced by [9](0009-use-saved-addresses-and-the-store-of-their-zone.md)

## Context

Without a delivery address the prices are those of a default store, and the cart cannot be changed. An account may have no address yet.

## Decision

Let the agent add an address. The server found its coordinates through OpenStreetMap and saved it only if the street and the house matched.

## Why

The site looks addresses up with its own Yandex and Google keys, so another source was used. The strict match came from a review: before it, a neighbouring house could have been saved.

## Consequences

- A mistake would send groceries to a wrong house.
- Saving a completely new address was never tried on the live site.
- It was removed the same day: entering an address is the user's job.
