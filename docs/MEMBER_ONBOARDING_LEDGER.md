# Member onboarding ledger — Phase 4.1

New member creation with an assigned paid plan now creates one unpaid `Subscription`
with one `renewalHistory` term. Previously, the member's plan/dates were saved without
a charge; dues stayed empty until a separate subscription or first payment created it.

## Transaction boundary

`POST /api/members` continues to use `withCapacityTransaction`. It authenticates the
owner/staff, resolves the gym and authorized branch, locks the Gym for capacity,
validates input and reads the scoped active plan. Member creation, the initial
subscription and the existing `member.created` audit record share that transaction
through Mongoose's existing transaction async-local session propagation.

The initial term snapshots the database plan name, duration and price, using the
member's server-calculated inclusive dates. No Payment, receipt or payment audit is
created when no money was received. The existing member audit captures the actor
and assigned fields; there is no new audit action or schema. Any failed required
write or capacity check aborts the transaction. A replica set is required; there
is no non-transactional fallback.

## Retry contract

An optional `Idempotency-Key` uses the existing payment-key validation. The server
namespaces and hashes it into `Subscription.createKey`, and hashes normalized member
input into `createFingerprint`. Existing clients without a header use a deterministic
key derived from that fingerprint. Ignored client expiry values and mutable catalog
prices are excluded. The existing unique `{ gymId, createKey }` index and gym write
lock protect concurrent requests; the existing unique gym/phone index also prevents
duplicate members submitted under different keys.

An identical replay returns the existing scoped member with HTTP 200 without another
term or audit; first creation returns 201. Reusing an explicit key with changed input
returns 409. A different-key duplicate phone retains the existing 409 field error.
A key cannot replay a member outside the authorized branch. Replaying after a catalog
edit or renewal does not rewrite history or add another charge.

## Existing ledger and validation

Dues, member payment summaries, installments, payment voiding and renewals continue
to use the existing Subscription/Payment ledger. The new unpaid term is visible
immediately, partial payments reduce its balance, full payment clears it and voiding
restores the voided amount. Catalog price edits do not change the term snapshot.

Talha explicitly chose to preserve validation during Phase 4.1: members still require
a plan and start date, plans require a positive whole-rupee price, and Subscription
prices have a minimum of one. No-plan requests and zero-price plans remain invalid;
they must not create financial records. Free-plan or optional-plan support is not
introduced. No schema, UI, currency or localization changes are needed.

## History and verification

There is no backfill or historical rewrite. Existing members without subscription
history retain their previous first-payment fallback, including its use of the then-
current plan price. Reconciling those older members requires a separately approved
data review/migration. Do not infer old agreed prices from today's catalog.

`tests/memberOnboarding.test.js` exercises actual route orchestration with mocked
database methods, replay/conflict behavior, snapshots, validation, roles and scope.
These tests do not prove MongoDB rollback or concurrent isolation.

`tests/memberOnboarding.integration.test.js` exercises actual handlers and persisted
balances, price changes, installments, voids, renewal replay, concurrent creation,
write-failure rollback, and gym/branch authorization. It requires both an independently
verified disposable replica set and `MONGODB_TEST_DISPOSABLE=YES`, uses the existing
test-URI safety guard and a unique per-run database, and cleans up only that database.
See `SAFE_DATABASE_INTEGRATION_TESTING.md`. Never substitute the application database.

Run after configuring the verified disposable environment:

```powershell
npm test -- tests/memberOnboarding.integration.test.js
npm run test:unit
npm run lint
npm run build
```

At implementation time no disposable target was configured, so database-backed
rollback/concurrency and authenticated browser workflows remain unverified.
