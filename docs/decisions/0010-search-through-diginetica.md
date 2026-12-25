# 10. Search through Diginetica, take prices from Green

Date: 2026-12-23 · Status: accepted

## Context

The site's own endpoint ([3](0003-search-with-the-sites-own-endpoint.md)) failed on a phrase that worked in the search box of the site. The box uses an external search service, Diginetica, with a public key that every visitor's browser sends.

## Decision

Ask Diginetica the same way for the product ids, their order and the total. Then ask Green for the prices and stock of these products in the user's store. Never send the login to Diginetica.

## Why

- The results match what the user sees on the site. The failing phrase worked, and a query that had matched 826 products now gave 14.
- Sorting by price became useful again.
- Diginetica also lists goods that the user's store does not have, and it answers for stores that do not exist. Its prices and stock cannot be trusted for one store.

## Consequences

- A third party receives the query text and the store number, as it does from the site itself.
- Goods missing in the store are dropped, so a page can be shorter than asked. `notInStore` says how many.
- It understands typos worse than the old endpoint, and long queries narrow the results a lot. The tool description tells the agent to search briefly.
- A changed key or service breaks the search, while the rest keeps working.
