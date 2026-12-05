# shop-api (Quorum demo fixture)

A small TypeScript storefront API used by Quorum's demo mode. It is intentionally
not production code: the PR fixtures add a hardcoded key, remove `getOrder` while
`cart` and `checkout` still call it, and add a payments path that forces the
Security Guild level.

Areas: `auth/`, `payments/`, `orders/`, `catalog/`, `infra/`.

The public mirror is `quorum-demo/shop-api`; pre-index it on deepwiki.com before a
live demo so the DeepWiki adapter has architecture pages to read.
