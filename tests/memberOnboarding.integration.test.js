import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { randomBytes, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { NextRequest } from "next/server.js";
import { isolatedTestUri } from "./testDatabaseConfig.js";

const projectUrl = new URL("../", import.meta.url).href;
registerHooks({ resolve(specifier, context, nextResolve) {
  if (context.parentURL?.startsWith(projectUrl) && !context.parentURL.includes("/node_modules/") && specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) {
    const candidate = new URL(`${specifier}.js`, context.parentURL);
    if (existsSync(candidate)) return nextResolve(candidate.href, context);
  }
  return nextResolve(specifier, context);
} });
const testUri = isolatedTestUri(process.env.MONGODB_URI_TEST, "member_onboarding");

test("member onboarding financial workflow on an isolated replica set", { skip: !testUri || process.env.MONGODB_TEST_DISPOSABLE !== "YES" }, async (t) => {
  const prior = { uri: process.env.MONGODB_URI, secret: process.env.AUTH_SESSION_SECRET };
  process.env.MONGODB_URI = testUri;
  process.env.AUTH_SESSION_SECRET = randomBytes(32).toString("hex");
  let connected = false;
  try {
    const { default: connect } = await import("../lib/db.js");
    const { createSession } = await import("../lib/auth.js");
    const { gymToday } = await import("../lib/subscriptionRules.js");
    const { LAUNCH_PLANS } = await import("../config/plans.js");
    const { planSnapshot } = await import("../lib/platformBillingRules.js");
    const models = {};
    for (const name of ["Gym", "Branch", "User", "GymMembership", "AuthSession", "Member", "Plan", "Payment", "Subscription", "AuditLog", "Counter", "Trainer", "SaaSPlan"]) models[name] = (await import(`../models/${name}.js`)).default;
    const { Gym, Branch, User, GymMembership, Member, Plan, Payment, Subscription, AuditLog, SaaSPlan } = models;
    const { POST: createMember } = await import("../app/api/members/route.js");
    const { POST: pay } = await import("../app/api/payments/route.js");
    const { PATCH: voidPayment } = await import("../app/api/payments/[id]/route.js");
    const { GET: dues } = await import("../app/api/payments/dues/route.js");
    const { POST: renew } = await import("../app/api/subscriptions/[id]/renew/route.js");
    assert.equal(mongoose.connection.readyState, 0);
    await connect();
    connected = true;
    assert.equal(mongoose.connection.name, new URL(testUri).pathname.slice(1));
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    assert.ok(hello.setName, "A verified disposable replica set is required");
    for (const Model of Object.values(models)) await Model.init();
    const catalog = await SaaSPlan.create(LAUNCH_PLANS.find((p) => p.key === "professional"));
    const subscription = { planId: catalog._id, planSnapshot: planSnapshot(catalog), status: "active", periodStart: new Date(Date.now() - 86400000), periodEnd: new Date(Date.now() + 86400000 * 30) };
    const gym = await Gym.create({ name: "Synthetic Onboarding Gym", slug: "synthetic-onboarding", saasSubscription: subscription });
    const otherGym = await Gym.create({ name: "Synthetic Other Gym", slug: "synthetic-other", saasSubscription: subscription });
    const branch = await Branch.create({ gymId: gym._id, name: "Synthetic East" });
    await Branch.create({ _id: gym._id, gymId: gym._id, name: "Main", isDefault: true });
    const owner = await User.create({ email: "onboarding-owner@example.test", passwordHash: "synthetic", role: "staff" });
    const trainer = await User.create({ email: "onboarding-trainer@example.test", passwordHash: "synthetic", role: "staff" });
    const staff = await User.create({ email: "onboarding-staff@example.test", passwordHash: "synthetic", role: "staff" });
    await GymMembership.create([
      { gymId: gym._id, userId: owner._id, role: "gym_owner" },
      { gymId: gym._id, userId: trainer._id, role: "trainer" },
      { gymId: gym._id, branchId: branch._id, userId: staff._id, role: "gym_admin" },
    ]);
    const cookieName = process.env.NODE_ENV === "production" ? "__Host-fitivo_session" : "fitivo_session";
    const tokenFor = async (user) => (await createSession(user._id)).cookies.get(cookieName).value;
    const ownerToken = await tokenFor(owner);
    const trainerToken = await tokenFor(trainer);
    const staffToken = await tokenFor(staff);
    const plan = await Plan.create({ gymId: gym._id, branchId: gym._id, name: "Synthetic Paid", price: 1000, durationDays: 30 });
    const foreignPlan = await Plan.create({ gymId: otherGym._id, branchId: otherGym._id, name: "Synthetic Foreign", price: 1000, durationDays: 30 });
    const branchPlan = await Plan.create({ gymId: gym._id, branchId: branch._id, name: "Synthetic East Plan", price: 1000, durationDays: 30 });
    const request = (path, { method = "POST", body, key = randomUUID(), token = ownerToken, branchId } = {}) => new NextRequest(`http://localhost${path}`, {
      method, headers: { origin: "http://localhost", "content-type": "application/json", "Idempotency-Key": key,
        cookie: `${cookieName}=${token}`, ...(branchId ? { "x-fitivo-branch": String(branchId) } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = async (response, status = 200) => {
      const result = await response.json();
      assert.equal(response.status, status, JSON.stringify(result));
      return result.data;
    };
    let phoneSequence = 0;
    const input = (extra = {}) => ({ fullName: "Synthetic Member", phone: `+1555${String(++phoneSequence).padStart(7, "0")}`, gender: "Other", planId: String(plan._id), startDate: gymToday(), ...extra });
    const balance = async (memberId) => {
      const rows = await data(await dues(request("/api/payments/dues", { method: "GET" })));
      return rows.find((row) => row.memberId === String(memberId))?.balance || 0;
    };
    let member, term;
    const originalBody = input();
    const createKey = randomUUID();

    await t.test("paid onboarding appears immediately in dues without a payment", async () => {
      member = await data(await createMember(request("/api/members", { body: originalBody, key: createKey })), 201);
      term = await Subscription.findOne({ gymId: gym._id, memberId: member._id }).lean();
      assert.equal(term.renewalHistory.length, 1);
      assert.equal(term.agreedPrice, 1000);
      assert.equal(await balance(member._id), 1000);
      assert.equal(await Payment.countDocuments({ gymId: gym._id, memberId: member._id }), 0);
      assert.equal(await AuditLog.countDocuments({ gymId: gym._id, resourceId: member._id, action: "member.created", actorId: owner._id }), 1);
    });
    await t.test("duplicate requests and later catalog edits preserve the original charge", async () => {
      await Plan.updateOne({ gymId: gym._id, _id: plan._id }, { $set: { price: 2000 } });
      const replay = await data(await createMember(request("/api/members", { body: originalBody, key: createKey })));
      assert.equal(replay._id, member._id);
      assert.equal(await balance(member._id), 1000);
      assert.equal(await Subscription.countDocuments({ gymId: gym._id, memberId: member._id }), 1);
      assert.equal((await createMember(request("/api/members", { body: input(), key: createKey }))).status, 409);
    });
    let firstPayment;
    await t.test("partial payment reduces dues", async () => {
      firstPayment = await data(await pay(request("/api/payments", { body: { memberId: member._id, amountPaid: 400, method: "cash", paymentDate: gymToday() } })), 201);
      assert.equal(await balance(member._id), 600);
    });
    await t.test("full payment clears dues without another charge", async () => {
      await data(await pay(request("/api/payments", { body: { memberId: member._id, amountPaid: 600, method: "cash", paymentDate: gymToday() } })), 201);
      assert.equal(await balance(member._id), 0);
      assert.equal(await Subscription.countDocuments({ gymId: gym._id, memberId: member._id }), 1);
    });
    await t.test("void restores balance and preserves the payment", async () => {
      await data(await voidPayment(request(`/api/payments/${firstPayment._id}`, { method: "PATCH", body: { action: "void", reason: "Synthetic correction" } }), { params: Promise.resolve({ id: firstPayment._id }) }));
      assert.equal(await balance(member._id), 400);
      assert.equal(await Payment.countDocuments({ gymId: gym._id, _id: firstPayment._id, voided: true }), 1);
    });
    await t.test("renewal retry adds exactly one new charge", async () => {
      const key = randomUUID(), context = { params: Promise.resolve({ id: String(term._id) }) };
      const call = () => renew(request(`/api/subscriptions/${term._id}/renew`, { body: {}, key }), context);
      await data(await call(), 201);
      await data(await call());
      const renewed = await Subscription.findOne({ gymId: gym._id, _id: term._id }).lean();
      assert.equal(renewed.renewalHistory.length, 2);
      assert.equal(await balance(member._id), 2400);
    });
    await t.test("concurrent identical requests create one member and one term", async () => {
      const body = input(), key = randomUUID();
      const responses = await Promise.all([createMember(request("/api/members", { body, key })), createMember(request("/api/members", { body, key }))]);
      assert.deepEqual(responses.map((response) => response.status).sort(), [200, 201]);
      const members = await Member.find({ gymId: gym._id, phone: body.phone }).lean();
      assert.equal(members.length, 1);
      assert.equal(await Subscription.countDocuments({ gymId: gym._id, memberId: members[0]._id }), 1);
    });
    await t.test("subscription or audit failure rolls back every onboarding write", async (t) => {
      for (const Model of [Subscription, AuditLog]) {
        const body = input();
        const before = await Subscription.countDocuments({ gymId: gym._id });
        const auditBefore = await AuditLog.countDocuments({ gymId: gym._id });
        const failingWrite = t.mock.method(Model, "create", async () => { throw new Error("Synthetic write failure"); });
        try { assert.equal((await createMember(request("/api/members", { body }))).status, 500); }
        finally { failingWrite.mock.restore(); }
        assert.equal(await Member.countDocuments({ gymId: gym._id, phone: body.phone }), 0);
        assert.equal(await Subscription.countDocuments({ gymId: gym._id }), before);
        assert.equal(await AuditLog.countDocuments({ gymId: gym._id }), auditBefore);
      }
    });
    await t.test("no-plan and free-plan input remains invalid and creates no charge", async () => {
      const body = input();
      delete body.planId;
      const before = await Subscription.countDocuments({ gymId: gym._id });
      assert.equal((await createMember(request("/api/members", { body }))).status, 400);
      assert.equal(await Member.countDocuments({ gymId: gym._id, phone: body.phone }), 0);
      await assert.rejects(Plan.create({ gymId: gym._id, name: "Synthetic Free", price: 0, durationDays: 30 }), /Price/);
      assert.equal(await Subscription.countDocuments({ gymId: gym._id }), before);
    });
    await t.test("tenant and branch boundaries reject unauthorized assignments", async () => {
      for (const planId of [foreignPlan._id, branchPlan._id]) {
        assert.equal((await createMember(request("/api/members", { body: input({ planId: String(planId) }) }))).status, 400);
      }
      assert.equal((await createMember(request("/api/members", { body: input(), token: trainerToken }))).status, 403);
      assert.equal((await createMember(request("/api/members", { body: input(), token: staffToken, branchId: gym._id }))).status, 403);
      const assigned = await data(await createMember(request("/api/members", { body: input({ planId: String(branchPlan._id) }), token: staffToken })), 201);
      const charge = await Subscription.findOne({ gymId: gym._id, memberId: assigned._id }).lean();
      assert.equal(String(charge.branchId), String(branch._id));
      assert.equal(await Subscription.countDocuments({ gymId: otherGym._id }), 0);
    });
  } finally {
    if (connected) {
      assert.equal(mongoose.connection.name, new URL(testUri).pathname.slice(1));
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
      globalThis.mongooseCache = { connection: null, promise: null };
    }
    for (const [key, value] of [["MONGODB_URI", prior.uri], ["AUTH_SESSION_SECRET", prior.secret]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
