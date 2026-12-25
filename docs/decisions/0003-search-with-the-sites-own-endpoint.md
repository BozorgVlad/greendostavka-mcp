# 3. Search with the site's own endpoint

Date: 2026-12-23 · Status: replaced by [10](0010-search-through-diginetica.md)

## Context

The site's API has `products/search/`. It works without a login and returns prices for a store.

## Decision

Use it for `search_products`. When it failed with HTTP 500 on a phrase, repeat the query without words such as "для" and "с".

## Why

It was the search found in the site's code, and simple queries gave sensible results.

## Consequences

- It matched almost the whole catalog: about 900 products for one fruit. Sorting by price was useless and was removed.
- Ready meals came before raw meat, and one brand that the store sells was not found.
- The retry hid the real problem: the search box of the site does not use this endpoint. The same phrase worked on the site, which led to decision 10.
