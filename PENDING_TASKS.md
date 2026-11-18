# Fitivo — Prioritized Pending Tasks

This document tracks all outstanding tasks, bugs, technical debt, and recommended improvements categorized by priority.

---

## P0 — Security & Data-Integrity Risks (Blockers Before Production)

- [ ] **Rotate Exposed MongoDB Atlas Database Credentials**
  - **Issue:** The MongoDB Atlas connection string and password were leaked in historical Git commit `1d987e8` (`.env.example`). Verification confirmed the current `.env.local` still uses that exact credential hash.
  - **Action:** In MongoDB Atlas, reset the database user password immediately. Update `.env.local` with the new credentials. Never commit `.env.local`.
- [ ] **Rotate Authentication Session Secret**
  - **Issue:** `AUTH_SESSION_SECRET` was documented in development logs.
  - **Action:** Generate a fresh 64-character random hex string for production deployment.
- [ ] **Provision Independent Disposable Test Database**
  - **Issue:** `.env.test.local` previously reused the application cluster host, which triggers the safety refusal guard in `tests/testDatabaseConfig.js`.
  - **Action:** Create an isolated local MongoDB instance (e.g., port 27018) or a dedicated Atlas test cluster with unique credentials for integration testing.

---

## P1 — Important Functional Issues & Gaps

- [ ] **Align Playwright E2E Auth Tests with Localization Policy**
  - **Issue:** `tests/e2e/auth.spec.mjs` expects the login form heading to contain `"Good to see you again"`. However, `config/locales.js` sets the default country to `PK` which defaults to `ur-PK`, rendering `"آپ کو دوبارہ دیکھ کر خوشی ہوئی۔"`.
  - **Action:** Update `auth.spec.mjs` to test explicitly with `fitivo-locale=en-US` and `fitivo-locale=ur-PK` cookie states, verifying both English and Urdu flows.
- [ ] **Build Owner Audit Log Viewer UI**
  - **Issue:** Payment voiding and member edits write entries to the `AuditLog` collection, but there is no owner-facing dashboard view or API endpoint to browse and search the audit trail.
  - **Action:** Create `/dashboard/audit` (or a tab under `/settings`) showing date, actor, action type (`payment_void`, `member_edit`), and details.
- [ ] **Eliminate Mongoose `.$where` Save Guard Assignments**
  - **Issue:** 4 occurrences of Mongoose document `.$where` remain in route handlers (`app/api/gym/billing/route.js:70`, `app/api/admin/billing/route.js:317,343`, `app/api/admin/gym-owners/route.js:44`).
  - **Action:** Refactor these save-guards into standard atomic `findOneAndUpdate` queries with explicit `{ _id, gymId }` query filters.
- [ ] **Restore Standalone `scripts/check-auth-ui.mjs` Webpack ESM Resolution**
  - **Issue:** `scripts/check-auth-ui.mjs` fails under ESM `"type": "module"` because its webpack configuration lacks full extension resolution (`.js`).
  - **Action:** Add `resolve: { fullySpecified: false }` to the webpack configuration in `scripts/check-auth-ui.mjs`.

---

## P2 — UI Improvements & Enhancements (Post-MVP / Polish)

- [ ] **WhatsApp Notification Integration for Payments and Renewals**
  - **Description:** Implement direct WhatsApp click-to-chat or Cloud API integration for sending receipts and fee renewal reminders to Pakistani gym members.
- [ ] **Gym Member Self-Service Portal (Mobile-First)**
  - **Description:** Allow gym members to view their own attendance history, active subscription expiry, and fee receipts on mobile.
- [ ] **Gym Expense Tracker Module**
  - **Description:** Allow gym owners to record rent, trainer salaries, electricity bills, and equipment maintenance to provide a net monthly profit/loss statement.
- [ ] **Dark Mode Support for Workspace**
  - **Description:** Implement dark theme toggle across the Owner Workspace and Superadmin views using Tailwind `dark:` utilities.
- [ ] **Data Export / Deletion Compliance (Privacy / GDPR / Local Regulations)**
  - **Description:** Add one-click full data export (JSON/ZIP) and gym data purge for owners requesting complete account removal.
