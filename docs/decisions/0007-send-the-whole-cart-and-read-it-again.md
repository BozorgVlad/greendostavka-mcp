# 7. Send the whole cart and read it again

Date: 2026-12-23 · Status: accepted

## Context

`PUT carts/{id}/products` replaces the whole cart with the list it gets. Sending only the changes would delete everything else.

## Decision

- Read the cart right before the write, apply the changes and send every line, including bags that the site added.
- Send nothing if nothing would change.
- Read the cart again and report what it really holds, for each product.
- If the answer to the write is lost, do not repeat it. Tell the agent to call `get_cart` first.
- Run changes one after another inside the server.

## Why

- A review found that a product added on the site during an update could be lost. Reading right before the write leaves only a very short moment for that.
- A successful answer does not prove what is in the cart. After a lost answer the write may have worked.

## Consequences

- Each update costs several requests.
- The queue lives in one process. Two agents have two servers, and one can overwrite the other's change and still report `ok`. A later review reproduced this. It was not fixed here; beldostavki-mcp has a lock between its own processes on Windows.
- This code wrote to a live cart before the review fixes. After them it was tested on a fake site only.
