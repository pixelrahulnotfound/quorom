# shop-api engineering standards (demo fixture)

1. Every exported function that changes behavior needs a focused test.
2. Never commit credentials. Use the secret manager; rotate on exposure.
3. Payments and auth paths require a Security Guild review.
4. Public response shapes are contracts: add fields compatibly, never silently remove them.
5. Migrations need a documented rollback or an explicit irreversible note.
6. Errors are values at boundaries; do not throw through HTTP handlers without mapping.
7. Avoid N+1 queries in request paths; batch reads.
8. Shared mutable counters need an atomic update.
