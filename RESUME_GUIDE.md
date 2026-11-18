# Fitivo — Developer Resume Guide

This guide contains everything you or any developer needs to safely resume work on Fitivo after this pause.

---

## 1. Git State at Pause

- **Active Branch:** `main`
- **Latest Commit:** `173ef48` (*"paused"*)
- **Remote:** `origin/main` (`https://github.com/talhamalik25/GYM-CRM.git`)
- **Working Tree:** Clean (all changes preserved and backed up)
- **Local Timestamped Backup Location:**
  `F:\programming\fitivo-backup-20261109-185000`  
  *(Contains full source and commit history; excludes `node_modules`, `.next`, `test-results`, and secret files).*

---

## 2. Prerequisites

Ensure your system has the following tools installed and accessible via PATH:
- **Node.js:** v20.x or v22+ (verified on Node.js v24.11.1)
- **npm:** v10+
- **Git:** v2.40+
- **Browser:** Google Chrome (for Playwright browser tests)

---

## 3. Required Environment Variables

Create `.env.local` in the project root by copying `.env.example`:

```bash
cp .env.example .env.local
```

Populate the required variable names (NEVER commit `.env.local` to Git):

| Variable Name | Purpose | Example / Format |
|---|---|---|
| `MONGODB_URI` | MongoDB replica-set connection string | `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/fitivo?retryWrites=true&w=majority` |
| `AUTH_SESSION_SECRET` | 64-character hex key for signing sessions | Generate via `node -e "console.log(crypto.randomBytes(32).toString('hex'))"` |
| `GYM_TIMEZONE` | Fallback gym timezone | `Asia/Karachi` |
| `PUBLIC_REGISTRATION_ENABLED` | Toggle public self-registration | `true` or `false` |
| `PUBLIC_TRIAL_PLAN_ID` | Default SaaSPlan ObjectId for public trial | MongoDB ObjectId string |
| `CRON_SECRET` | Secret token for background crons | Random 32+ character string |
| `SAAS_EXPIRY_CRON_SECRET` | Secret token for `/api/cron/saas-expiry` | Random 32+ character string |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Display support email | `support@fitivo.pk` |
| `NEXT_PUBLIC_SUPPORT_WHATSAPP` | Display support WhatsApp number | `+923001234567` |

---

## 4. Safe Development & Test Database Setup

### App Database (`MONGODB_URI`)
- Must support **MongoDB Transactions** (MongoDB Atlas cluster or local Replica Set).
- Before starting, **rotate the MongoDB user password in MongoDB Atlas** because the prior credential was committed to history.

### Test Database (`MONGODB_URI_TEST`)
- **DO NOT** reuse the application database host or credentials for testing.
- `tests/testDatabaseConfig.js` enforces strict safety preflight checks:
  1. Refuses tests if host matches `MONGODB_URI`.
  2. Refuses tests if credentials match `MONGODB_URI`.
  3. Database name must contain `test`, `testing`, or `disposable`.
  4. Remote test clusters require `MONGODB_TEST_DISPOSABLE=YES` in `.env.test.local`.
- Create `.env.test.local` only when running full integration tests:
  ```env
  MONGODB_URI_TEST=mongodb://127.0.0.1:27018/fitivo-test-disposable
  MONGODB_TEST_DISPOSABLE=YES
  ```

---

## 5. Verification & Test Commands

Run these commands from `F:\programming\gym-crm`:

```bash
# 1. Run all unit and mocked security tests (No DB connection needed)
npm run test:unit

# 2. Run full test runner (checks safety preflight)
npm test

# 3. Run ESLint check
npm run lint

# 4. Run browser smoke check (uses ephemeral production server)
node scripts/browser-smoke.js

# 5. Build production bundle
npm run build
```

---

## 6. Local Startup Commands

### Start Development Server
```bash
npm run dev
```
Access at: `http://localhost:3000`

### Start Production Server (Post-Build)
```bash
npm run build
npm run start
```

### Bootstrap Initial Accounts (Interactive CLI)
```bash
# Create an initial user
npm run user:create

# Promote user to platform superadmin
npm run user:promote

# Reset user password safely
npm run user:reset-password
```

---

## 7. Steps to Resume Development

1. **Verify Git State:**
   ```bash
   git status
   git branch
   ```
2. **Ensure Fresh Credentials in `.env.local`:**
   Rotate MongoDB Atlas password and verify connection.
3. **Run Safety Checks:**
   ```bash
   npm run test:unit
   npm run lint
   npm run build
   ```
4. **Create a Feature Branch:**
   ```bash
   git checkout -b feat/your-feature-name
   ```

---

## 8. Recommended First Task After Resuming

**Task:** Align Playwright E2E Tests with Default Urdu Locale Policy  
- **Context:** `config/locales.js` now defaults Pakistan (`PK`) to Urdu (`ur-PK`). `tests/e2e/auth.spec.mjs` expects English headings on initial load.
- **Action:** Update `tests/e2e/auth.spec.mjs` to test locale cookie injection (`fitivo-locale=en-US` and `fitivo-locale=ur-PK`) and verify both English and Urdu login UI renderings without regression.
