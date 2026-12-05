# ADR 0001: Orders own their lifecycle

Status: accepted (demo fixture)

## Context

Checkout, cart, and payments all need order state. Splitting order reads across
modules made refunds inconsistent.

## Decision

`src/orders.ts` owns order reads and writes. Other modules import the public
functions instead of reading the database directly.

## Consequences

Removing or renaming an exported order function is a breaking change for cart and
checkout. Update callers in the same PR, or keep a compatibility shim.
