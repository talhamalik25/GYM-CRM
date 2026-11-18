import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { NextRequest } from "next/server.js";
import { memberOnboardingRequest } from "../lib/memberOnboarding.js";
import { LAUNCH_PLANS } from "../config/plans.js";
import { validatePlanBody } from "../lib/planApiResponse.js";
import { calculateOutstandingBalance } from "../lib/paymentRules.js";
import Member from "../models/Member.js";
import Subscription from "../models/Subscription.js";
import Plan from "../models/Plan.js";
import Payment from "../models/Payment.js";
import AuditLog from "../models/AuditLog.js";
import Gym from "../models/Gym.js";
import User from "../models/User.js";
import GymMembership from "../models/GymMembership.js";
import AuthSession from "../models/AuthSession.js";
import Trainer from "../models/Trainer.js";
import Branch from "../models/Branch.js";

const projectUrl = new URL("../", import.meta.url).href;
registerHooks({ resolve(specifier, context, nextResolve) {
  if (context.parentURL?.startsWith(projectUrl) && !context.parentURL.includes("/node_modules/") && specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) {
    const candidate = new URL(`${specifier}.js`, context.parentURL);
    if (existsSync(candidate)) return nextResolve(candidate.href, context);
  }
  return nextResolve(specifier, context);
} });
const gymId = "507f1f77bcf86cd799439011", actorId = "507f1f77bcf86cd799439022";
const planId = "507f1f77bcf86cd799439033", memberId = "507f1f77bcf86cd799439044";
const body = { fullName: "Synthetic Member", phone: "+15550000001", gender: "Other", planId, startDate: "2026-11-01" };
function query(value) {
  return { select() { return this; }, session() { return this; }, populate() { return this; },
    lean: async () => value, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } };
}
function filterValue(filter, key) {
  return filter[key] ?? filter.$and?.map((part) => filterValue(part, key)).find((value) => value !== undefined);
}
function setup(t, { role = "gym_owner", plan = {}, fail = "" } = {}) {
  const prior = { cache: globalThis.mongooseCache, uri: process.env.MONGODB_URI, secret: process.env.AUTH_SESSION_SECRET };
  globalThis.mongooseCache = { connection: {}, promise: null };
  process.env.MONGODB_URI = "mongodb://127.0.0.1:1/never_connect";
  process.env.AUTH_SESSION_SECRET = randomBytes(32).toString("hex");
  t.after(() => {
    globalThis.mongooseCache = prior.cache;
    for (const [key, value] of [["MONGODB_URI", prior.uri], ["AUTH_SESSION_SECRET", prior.secret]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  t.mock.method(mongoose, "connect", () => { throw new Error("No database connections in unit tests"); });
  const state = { member: null, subscription: null, audits: [], aborted: false };
  let inTransaction = false;
  t.mock.method(mongoose.connection, "transaction", async (work) => {
    inTransaction = true;
    try { return await work({ inTransaction: () => true }); }
    catch (error) { state.aborted = true; throw error; }
    finally { inTransaction = false; }
  });
  const gym = { _id: gymId, status: "active", timezone: "Asia/Karachi", saasSubscription: { status: "active", periodEnd: new Date("2099-01-01"), planSnapshot: LAUNCH_PLANS.find((p) => p.key === "professional") } };
  t.mock.method(AuthSession, "findOne", () => query({ userId: actorId, authVersion: 0 }));
  t.mock.method(User, "findOne", () => query({ _id: actorId, email: "synthetic@example.test", role: "staff", authVersion: 0 }));
  t.mock.method(GymMembership, "find", () => query([{ userId: actorId, gymId, role, status: "active" }]));
  t.mock.method(Gym, "findById", () => query(gym));
  t.mock.method(Gym, "findOneAndUpdate", () => query(gym));
  for (const Model of [Member, Trainer, GymMembership, Branch]) t.mock.method(Model, "countDocuments", () => query(0));
  t.mock.method(Plan, "findOne", (filter) => {
    assert.equal(String(filterValue(filter, "gymId")), gymId);
    return query(plan === null ? null : { _id: planId, gymId, branchId: gymId, name: "Synthetic Plan", price: 1000, durationDays: 30, isActive: true, ...plan });
  });
  t.mock.method(Subscription, "findOne", (filter) => {
    assert.equal(String(filterValue(filter, "gymId")), gymId);
    return query(state.subscription?.createKey === filterValue(filter, "createKey") ? state.subscription : null);
  });
  t.mock.method(Member, "findOne", (filter) => { assert.equal(String(filterValue(filter, "gymId")), gymId); return query(state.member); });
  t.mock.method(Member, "create", async (fields) => {
    assert.ok(inTransaction);
    state.member = { _id: memberId, ...fields, populate: async () => {} };
    return state.member;
  });
  t.mock.method(Subscription, "create", async (fields) => {
    assert.ok(inTransaction);
    if (fail === "subscription") throw new Error("Synthetic subscription failure");
    assert.equal(state.subscription, null, "a replay must not create another term");
    state.subscription = { _id: "507f1f77bcf86cd799439066", ...fields };
    return state.subscription;
  });
  t.mock.method(AuditLog, "create", async (records) => {
    assert.ok(inTransaction);
    if (fail === "audit") throw new Error("Synthetic audit failure");
    state.audits.push(...records);
  });
  return state;
}
async function create(input = body, key = null) {
  const { POST } = await import("../app/api/members/route.js");
  const cookie = process.env.NODE_ENV === "production" ? "__Host-fitivo_session" : "fitivo_session";
  return POST(new NextRequest("http://localhost/api/members", { method: "POST", headers: {
    origin: "http://localhost", "content-type": "application/json", cookie: `${cookie}=${randomBytes(32).toString("base64url")}`,
    ...(key === null ? {} : { "Idempotency-Key": key }),
  }, body: JSON.stringify(input) }));
}

test("onboarding fingerprints normalize persisted input and namespace request keys", () => {
  assert.deepEqual(memberOnboardingRequest(body, null), memberOnboardingRequest({ ...body, phone: "+1 (555) 000-0001", fullName: " Synthetic Member ", email: "" }, null));
  const key = "synthetic-request-0001";
  assert.equal(memberOnboardingRequest(body, key).createKey, memberOnboardingRequest({ ...body, notes: "changed" }, key).createKey);
  assert.notEqual(memberOnboardingRequest(body, key).fingerprint, memberOnboardingRequest({ ...body, notes: "changed" }, key).fingerprint);
  assert.throws(() => memberOnboardingRequest(body, "bad"), /valid request key/);
});

test("member POST writes one unpaid term and tenant audit inside the transaction", async (t) => {
  const state = setup(t);
  assert.equal((await create()).status, 201);
  assert.equal(state.subscription.agreedPrice, 1000);
  assert.equal(state.subscription.renewalHistory.length, 1);
  assert.equal(state.subscription.renewalHistory[0].planSnapshot.agreedPrice, 1000);
  assert.equal(state.subscription.expiryDate.toISOString().slice(0, 10), "2026-11-30");
  assert.equal(state.subscription.memberId, memberId);
  assert.equal(String(state.subscription.gymId), gymId);
  assert.equal(String(state.subscription.branchId), gymId);
  assert.equal(state.audits.length, 1);
  assert.equal(String(state.audits[0].actorId), actorId);
  assert.equal(String(state.audits[0].gymId), gymId);
  assert.equal((await create()).status, 200);
  assert.equal(state.audits.length, 1);
});

test("explicit request replay succeeds but changed payload conflicts", async (t) => {
  const plan = { price: 1000 };
  const state = setup(t, { plan });
  const key = "synthetic-request-0002";
  assert.equal((await create(body, key)).status, 201);
  plan.price = 2000;
  assert.equal((await create(body, key)).status, 200);
  assert.equal(state.subscription.renewalHistory[0].planSnapshot.agreedPrice, 1000);
  assert.equal((await create({ ...body, phone: "+15550000002" }, key)).status, 409);
  assert.equal(state.audits.length, 1);
});

test("onboarding snapshot feeds existing partial, full and void balance rules", async (t) => {
  const state = setup(t);
  assert.equal((await create()).status, 201);
  const price = state.subscription.renewalHistory[0].planSnapshot.agreedPrice;
  assert.equal(calculateOutstandingBalance(price, []).outstanding, 1000);
  assert.equal(calculateOutstandingBalance(price, [{ amountPaid: 400 }]).outstanding, 600);
  assert.equal(calculateOutstandingBalance(price, [{ amountPaid: 400 }, { amountPaid: 600 }]).outstanding, 0);
  assert.equal(calculateOutstandingBalance(price, [{ amountPaid: 400, voided: true }, { amountPaid: 600 }]).outstanding, 400);
  const { GET: dues } = await import("../app/api/payments/dues/route.js");
  t.mock.method(Payment, "aggregate", () => Promise.resolve([]));
  t.mock.method(Subscription, "find", (filter) => {
    assert.equal(String(filterValue(filter, "gymId")), gymId);
    return query([state.subscription]);
  });
  t.mock.method(Member, "find", (filter) => {
    assert.equal(String(filterValue(filter, "gymId")), gymId);
    return query([state.member]);
  });
  let payments = [];
  t.mock.method(Payment, "find", (filter) => {
    assert.equal(String(filterValue(filter, "gymId")), gymId);
    assert.deepEqual(filterValue(filter, "voided"), { $ne: true });
    return query(payments.filter((payment) => !payment.voided));
  });
  const cookie = process.env.NODE_ENV === "production" ? "__Host-fitivo_session" : "fitivo_session";
  const checkDues = async (expected) => {
    const response = await dues(new NextRequest("http://localhost/api/payments/dues", { headers: { cookie: `${cookie}=${randomBytes(32).toString("base64url")}` } }));
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.equal(data.find((entry) => entry.memberId === memberId).balance, expected);
  };
  await checkDues(1000);
  const term = { subscriptionId: state.subscription._id, renewalKey: state.subscription.createKey };
  payments = [{ ...term, amountPaid: 400 }];
  await checkDues(600);
  payments.push({ ...term, amountPaid: 600 });
  await checkDues(0);
  payments[0].voided = true;
  await checkDues(400);
});

test("existing no-plan and zero-price validation is preserved without financial writes", async (t) => {
  const state = setup(t);
  const noPlan = { ...body }; delete noPlan.planId;
  assert.equal((await create(noPlan)).status, 400);
  assert.equal((await create({ ...body, planId: "" })).status, 400);
  assert.equal(state.member, null);
  assert.equal(state.subscription, null);
  assert.ok(validatePlanBody({ name: "Free", price: 0, durationDays: 30 }).fields.price);
  await assert.rejects(new Plan({ gymId, name: "Free", price: 0, durationDays: 30 }).validate(), (error) => Boolean(error.errors.price));
  await assert.rejects(new Subscription({ originalPrice: 0, agreedPrice: 0 }).validate(), (error) => Boolean(error.errors.agreedPrice));
});

test("subscription and audit failures abort the capacity transaction", async (t) => {
  for (const fail of ["subscription", "audit"]) await t.test(fail, async (t) => {
    const state = setup(t, { fail });
    assert.equal((await create()).status, 500);
    assert.equal(state.aborted, true, "wrapper must abort, not commit an error response");
  });
});

test("onboarding rejects foreign plans, forged fields, invalid keys and trainers", async (t) => {
  await t.test("unavailable scoped plan", async (t) => {
    const state = setup(t, { plan: null });
    assert.equal((await create()).status, 400);
    assert.equal(state.member, null);
  });
  await t.test("client ownership and prices", async (t) => {
    const state = setup(t);
    for (const extra of [{ gymId }, { branchId: gymId }, { agreedPrice: 1 }, { price: 1 }]) assert.equal((await create({ ...body, ...extra })).status, 400);
    assert.equal((await create(body, "bad")).status, 400);
    assert.equal(state.member, null);
  });
  await t.test("trainer role", async (t) => {
    const state = setup(t, { role: "trainer" });
    assert.equal((await create()).status, 403);
    assert.equal(state.member, null);
  });
  await t.test("mismatched plan branch aborts creation", async (t) => {
    const state = setup(t, { plan: { branchId: "507f1f77bcf86cd799439099" } });
    assert.equal((await create()).status, 400);
    assert.equal(state.aborted, true);
    assert.equal(state.subscription, null);
  });
  await t.test("authorized staff can onboard", async (t) => {
    const state = setup(t, { role: "gym_admin" });
    assert.equal((await create()).status, 201);
    assert.equal(state.subscription.memberId, memberId);
  });
});
