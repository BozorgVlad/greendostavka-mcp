# 11. Count weighed goods in packs and check limits here

Date: 2026-12-23 · Status: accepted

## Context

Green counts goods sold by weight in packs of about `weightStep` grams, while the price is per kilogram. The cart accepts any product id and any quantity: a product that does not exist and 9999 cartons of milk both went in.

## Decision

- `quantity` is always a whole number: pieces, or packs for weighed goods. The answer also gives the weight and the price of a pack.
- Before a write, check that the store has the product and cut the quantity to `limitInOrder`.
- For weighed goods this limit is in grams, so convert it to packs.
- A product that ran out can be reduced or removed, not increased.

## Why

- Packs are the unit the site itself uses for weighed goods.
- The site does not refuse impossible amounts, so the server has to.
- The first version read the limit of weighed goods as packs. A review found the mistake.

## Consequences

- Totals are approximate. For a pack sold as a range, `weightStep` can be the upper end, and then the sum is too high.
- The agent has to turn "two kilograms" into packs itself.
