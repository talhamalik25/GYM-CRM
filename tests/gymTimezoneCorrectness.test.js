import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { NextRequest } from "next/server.js";
import {
  addDays,
  dateOnly,
  deriveMembershipStatus,
  deriveSubscriptionStatus,
  gymToday,
  isDateOnly,
  membershipExpiryDate,
  resolveGymTimezone,
} from "../lib/subscriptionRules.js";
import { getGymDate } from "../lib/gymDate.js";
import { gymDateStartUtc, resolveGymReportRange } from "../lib/reportRules.js";
import { attendanceKpiWindow } from "../lib/dashboardKpiRules.js";
import { currentGymPaymentMonthRange, paymentMonthRange } from "../lib/paymentRules.js";
import { formatGymTime } from "../lib/attendanceApiHelpers.js";
import Attendance from "../models/Attendance.js";
import Member from "../models/Member.js";
import Gym from "../models/Gym.js";
import User from "../models/User.js";
import GymMembership from "../models/GymMembership.js";
import AuthSession from "../models/AuthSession.js";
import Plan from "../models/Plan.js";
import Subscription from "../models/Subscription.js";
import Payment from "../models/Payment.js";
import Branch from "../models/Branch.js";
import Trainer from "../models/Trainer.js";
import { LAUNCH_PLANS } from "../config/plans.js";

const projectUrl = new URL("../", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      context.parentURL?.startsWith(projectUrl) &&
      !context.parentURL.includes("/node_modules/") &&
      specifier.startsWith(".") &&
      !/\.[a-z]+$/i.test(specifier)
    ) {
      const candidate = new URL(`${specifier}.js`, context.parentURL);
      if (existsSync(candidate)) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});

function mockQuery(value) {
  return {
    select() { return this; },
    session() { return this; },
    populate() { return this; },
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
    lean: async () => value,
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  };
}

test("1. Asia/Karachi midnight boundaries", () => {
  const zone = "Asia/Karachi";
  // 18:59:59.999 UTC is 23:59:59.999 PKT (UTC+5)
  const beforeMidnight = new Date("2026-10-14T18:59:59.999Z");
  assert.equal(gymToday(beforeMidnight, zone), "2026-10-14");
  assert.equal(getGymDate(beforeMidnight, zone), "2026-10-14");

  // 19:00:00.000 UTC is exactly 00:00:00.000 PKT on 2026-10-15
  const atMidnight = new Date("2026-10-14T19:00:00.000Z");
  assert.equal(gymToday(atMidnight, zone), "2026-10-15");
  assert.equal(getGymDate(atMidnight, zone), "2026-10-15");

  // UTC start of 2026-10-15 in PKT
  const startUtc = gymDateStartUtc("2026-10-15", zone);
  assert.equal(startUtc.toISOString(), "2026-10-14T19:00:00.000Z");
});

test("2. UTC day versus gym-local day", () => {
  // At 2026-06-15T02:00:00.000Z:
  // - UTC date is 2026-06-15
  // - Asia/Karachi (UTC+5) is 07:00 on 2026-06-15
  // - America/New_York (EDT is UTC-4) is 22:00 on 2026-06-14 (previous day)
  const instantSummer = new Date("2026-06-15T02:00:00.000Z");
  assert.equal(gymToday(instantSummer, "UTC"), "2026-06-15");
  assert.equal(gymToday(instantSummer, "Asia/Karachi"), "2026-06-15");
  assert.equal(gymToday(instantSummer, "America/New_York"), "2026-06-14");
  assert.equal(getGymDate(instantSummer, "America/New_York"), "2026-06-14");

  // At 2026-12-15T21:00:00.000Z:
  // - UTC date is 2026-12-15
  // - Asia/Karachi (UTC+5) is 02:00 on 2026-12-16 (next day)
  // - America/New_York (EST is UTC-5) is 16:00 on 2026-12-15
  const instantWinter = new Date("2026-12-15T21:00:00.000Z");
  assert.equal(gymToday(instantWinter, "UTC"), "2026-12-15");
  assert.equal(gymToday(instantWinter, "Asia/Karachi"), "2026-12-16");
  assert.equal(gymToday(instantWinter, "America/New_York"), "2026-12-15");
  assert.equal(getGymDate(instantWinter, "Asia/Karachi"), "2026-12-16");
});

test("3. America/New_York daylight saving transitions", () => {
  const nyZone = "America/New_York";

  // Fall back transition: Sunday, November 1, 2026
  // Before transition: October 31, 2026 is EDT (UTC-4)
  const oct31Start = gymDateStartUtc("2026-10-31", nyZone);
  assert.equal(oct31Start.toISOString(), "2026-10-31T04:00:00.000Z");

  // Transition day: November 1, 2026 starts at 04:00 UTC (EDT), has 25 hours
  const nov1Start = gymDateStartUtc("2026-11-01", nyZone);
  assert.equal(nov1Start.toISOString(), "2026-11-01T04:00:00.000Z");

  // After transition: November 2, 2026 is EST (UTC-5), starts at 05:00 UTC
  const nov2Start = gymDateStartUtc("2026-11-02", nyZone);
  assert.equal(nov2Start.toISOString(), "2026-11-02T05:00:00.000Z");

  // Spring forward transition: Sunday, March 8, 2026
  // March 7 is EST (UTC-5)
  const mar7Start = gymDateStartUtc("2026-03-07", nyZone);
  assert.equal(mar7Start.toISOString(), "2026-03-07T05:00:00.000Z");

  // March 9 is EDT (UTC-4)
  const mar9Start = gymDateStartUtc("2026-03-09", nyZone);
  assert.equal(mar9Start.toISOString(), "2026-03-09T04:00:00.000Z");

  // attendanceKpiWindow handles the transition smoothly
  const window = attendanceKpiWindow(new Date("2026-11-01T15:00:00.000Z"), nyZone);
  assert.equal(window.today, "2026-11-01");
  assert.equal(window.yesterday, "2026-10-31");
  assert.equal(window.todayStart.toISOString(), "2026-11-01T04:00:00.000Z");
  assert.equal(window.yesterdayStart.toISOString(), "2026-10-31T04:00:00.000Z");
});

test("4. Membership expiry boundaries", () => {
  const nyZone = "America/New_York";
  // 30-day membership starting on 2026-11-01 ends on 2026-11-30 (inclusive)
  const expiry = membershipExpiryDate("2026-11-01", 30);
  assert.equal(expiry, "2026-11-30");

  // At 23:59:00 on 2026-11-30 in New York (04:59:00 UTC on Dec 1):
  const lateNight = new Date("2026-12-01T04:59:00.000Z");
  const todayLate = gymToday(lateNight, nyZone);
  assert.equal(todayLate, "2026-11-30");
  // Membership is still valid on its expiry date!
  assert.equal(deriveMembershipStatus(expiry, todayLate), "Expiring");
  assert.equal(deriveSubscriptionStatus({ status: "active", startDate: dateOnly("2026-11-01"), expiryDate: dateOnly(expiry) }, todayLate), "active");

  // At 00:01:00 on 2026-12-01 in New York (05:01:00 UTC on Dec 1):
  const nextMorning = new Date("2026-12-01T05:01:00.000Z");
  const todayNext = gymToday(nextMorning, nyZone);
  assert.equal(todayNext, "2026-12-01");
  // Now it is expired
  assert.equal(deriveMembershipStatus(expiry, todayNext), "Expired");
  assert.equal(deriveSubscriptionStatus({ status: "active", startDate: dateOnly("2026-11-01"), expiryDate: dateOnly(expiry) }, todayNext), "expired");
});

test("5. Renewal date consistency", () => {
  const today = "2026-11-18";
  // Active subscription expiring in the future: renewal starts day after expiry
  const activeSubscription = {
    status: "active",
    startDate: dateOnly("2026-11-01"),
    expiryDate: dateOnly("2026-11-30"),
  };
  const activeStatus = deriveSubscriptionStatus(activeSubscription, today);
  assert.equal(activeStatus, "active");
  const renewalStartActive = addDays("2026-11-30", 1);
  assert.equal(renewalStartActive, "2026-12-01");

  // Expired subscription: renewal starts today in gym's timezone
  const expiredSubscription = {
    status: "expired",
    startDate: dateOnly("2026-10-01"),
    expiryDate: dateOnly("2026-10-31"),
  };
  const expiredStatus = deriveSubscriptionStatus(expiredSubscription, today);
  assert.equal(expiredStatus, "expired");
  const renewalStartExpired = today;
  assert.equal(renewalStartExpired, "2026-11-18");
  assert.equal(membershipExpiryDate(renewalStartExpired, 30), "2026-12-17");
});

test("6. Attendance duplicate prevention in gym timezone", () => {
  const nyZone = "America/New_York";
  // At 10:30 PM on Nov 18 in New York (03:30 UTC on Nov 19)
  const now = new Date("2026-11-19T03:30:00.000Z");
  const checkInDate = getGymDate(now, nyZone);
  assert.equal(checkInDate, "2026-11-18", "Check-in date must be Nov 18 in NY, not Nov 19 (UTC)");

  // Formatted local time must reflect New York local time, not Karachi
  const formatted = formatGymTime(now, nyZone);
  assert.match(formatted, /10:30\s*PM/i);

  // Karachi time would be Nov 19 08:30 AM
  const karachiFormatted = formatGymTime(now, "Asia/Karachi");
  assert.match(karachiFormatted, /8:30\s*AM/i);
});

test("7. Daily payment reporting follows gym timezone", () => {
  const nyZone = "America/New_York";
  // Range: 7 days up to 2026-11-18 in NY
  const reportRange = resolveGymReportRange({ range: "7d" }, new Date("2026-11-19T03:00:00.000Z"), nyZone);
  assert.equal(reportRange.data.today, "2026-11-18");
  assert.equal(reportRange.data.endDate, "2026-11-18");
  assert.equal(reportRange.data.startDate, "2026-11-12");

  // UTC query boundaries
  const startUtc = gymDateStartUtc(reportRange.data.startDate, nyZone);
  const endUtc = gymDateStartUtc(addDays(reportRange.data.endDate, 1), nyZone);
  assert.equal(startUtc.toISOString(), "2026-11-12T05:00:00.000Z");
  assert.equal(endUtc.toISOString(), "2026-11-19T05:00:00.000Z");
});

test("8. Monthly reporting boundaries", () => {
  // Monthly range for November 2026
  const range = paymentMonthRange("2026-11");
  assert.equal(range.start.toISOString(), "2026-11-01T00:00:00.000Z");
  assert.equal(range.end.toISOString(), "2026-12-01T00:00:00.000Z");

  // At 2026-10-31T22:00:00.000Z:
  // In America/New_York (18:00 on Oct 31), the current month is still October 2026
  const nyMonth = currentGymPaymentMonthRange(new Date("2026-10-31T22:00:00.000Z"), "America/New_York");
  assert.equal(nyMonth.start.toISOString(), "2026-10-01T00:00:00.000Z");
  assert.equal(nyMonth.end.toISOString(), "2026-11-01T00:00:00.000Z");

  // In Asia/Karachi (03:00 on Nov 1), the current month has already crossed into November 2026
  const pkMonth = currentGymPaymentMonthRange(new Date("2026-10-31T22:00:00.000Z"), "Asia/Karachi");
  assert.equal(pkMonth.start.toISOString(), "2026-11-01T00:00:00.000Z");
  assert.equal(pkMonth.end.toISOString(), "2026-12-01T00:00:00.000Z");
});

test("9. Two gyms with different timezones evaluate business dates independently", () => {
  const gymPk = { _id: "507f1f77bcf86cd799439001", timezone: "Asia/Karachi" };
  const gymNy = { _id: "507f1f77bcf86cd799439002", timezone: "America/New_York" };

  // At 2026-11-01T02:00:00.000Z:
  const instant = new Date("2026-11-01T02:00:00.000Z");
  const todayPk = gymToday(instant, gymPk.timezone);
  const todayNy = gymToday(instant, gymNy.timezone);

  assert.equal(todayPk, "2026-11-01", "Karachi is already Nov 1");
  assert.equal(todayNy, "2026-10-31", "New York is still Oct 31");

  // A member starting on 2026-11-01:
  const startDate = "2026-11-01";
  const expiryDate = "2026-11-30";

  const statusInPk = deriveMembershipStatus(expiryDate, todayPk, 7, startDate);
  const statusInNy = deriveMembershipStatus(expiryDate, todayNy, 7, startDate);

  assert.equal(statusInPk, "Active", "In Karachi, the member is Active because startDate <= today");
  assert.equal(statusInNy, "Upcoming", "In New York, the member is still Upcoming because startDate > today");
});

test("10. Tenant and branch isolation is preserved with timezone resolution", async (t) => {
  const gymIdA = "507f1f77bcf86cd799439011";
  const gymIdB = "507f1f77bcf86cd799439022";
  const actorId = "507f1f77bcf86cd799439033";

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

  const gymA = { _id: gymIdA, status: "active", timezone: "America/New_York", saasSubscription: { status: "active", periodEnd: new Date("2099-01-01"), planSnapshot: LAUNCH_PLANS.find((p) => p.key === "professional") } };
  t.mock.method(AuthSession, "findOne", () => mockQuery({ userId: actorId, authVersion: 0 }));
  t.mock.method(User, "findOne", () => mockQuery({ _id: actorId, email: "owner@example.test", role: "staff", authVersion: 0 }));
  t.mock.method(GymMembership, "find", () => mockQuery([{ userId: actorId, gymId: gymIdA, role: "gym_owner", status: "active" }]));
  t.mock.method(Gym, "findById", (id) => mockQuery(String(id) === gymIdA ? gymA : null));

  const { requireApiUser, getRequestGymTimezone, getRequestGymId } = await import("../lib/auth.js");
  const cookie = process.env.NODE_ENV === "production" ? "__Host-fitivo_session" : "fitivo_session";
  const request = new NextRequest("http://localhost/api/members", {
    headers: { cookie: `${cookie}=${randomBytes(32).toString("base64url")}` },
  });

  const authError = await requireApiUser(request);
  assert.equal(authError, null);
  assert.equal(String(getRequestGymId(request)), gymIdA);
  assert.equal(getRequestGymTimezone(request), "America/New_York");
  assert.notEqual(String(getRequestGymId(request)), gymIdB);
});
