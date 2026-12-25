# 13. Keep this server next to beldostavki-mcp

Date: 2026-12-24 · Status: accepted

## Context

beldostavki-mcp was designed to replace three servers, one for each store. The first plan was to archive the old repositories after a comparison.

## Decision

Keep this repository as it is, not archived, so that it can still be connected on its own. New work goes into beldostavki-mcp.

## Why

- The owner wanted to be able to connect a single store separately.
- beldostavki-mcp can do that too, with `--stores green`, and it is the recommended way, because fixes are then made once. The old server stays as the second way.

## Consequences

- Fixes made in beldostavki-mcp do not come here by themselves. The problem with two processes in [decision 7](0007-send-the-whole-cart-and-read-it-again.md) stays.
- Both servers use the same login file, so nobody has to sign in twice, and signing out of one signs out of both.
- The two must not work with Green at the same time: this server does not know the lock of the other one.
