import { MAX_MONEY_RUPEES } from "../../../config/security.js";
import { writeAuditLog } from "../../../lib/auditLog.js";
import { readJsonBody, RequestBodyError, requestBodyErrorResponse } from "../../../lib/requestBody.js";
import mongoose from "mongoose";
import connectToDatabase from "../../../lib/db";
import { errorResponse, successResponse } from "../../../lib/planApiResponse";
import { addDays, dateOnly, deriveSubscriptionStatus, gymToday, isDateOnly } from "../../../lib/subscriptionRules";
import { requireApiUser, getRequestActorId, getRequestGymId, tenantFilter, getRequestScope, getRequestBranchId, getRequestGymTimezone } from "../../../lib/auth";
import Member from "../../../models/Member";
import Plan from "../../../models/Plan";
import Payment from "../../../models/Payment";
import Subscription from "../../../models/Subscription";
import generateReceiptNumber from "../../../lib/generateReceiptNumber";
import { lockMemberVersion, paymentLedgerErrorResponse, runLedgerTransaction, syncMemberSubscriptionFields } from "../../../lib/paymentLedger";
import { isValidIdempotencyKey } from "../../../lib/paymentRules";

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const methods = ["cash", "bank_transfer", "easypaisa", "jazzcash"];

async function serialize(subscription, request) {
  const s = subscription.toObject ? subscription.toObject() : subscription;
  const [member, plan, payments] = await Promise.all([
    Member.findOne(tenantFilter(request, { _id: s.memberId })).select("fullName phone email").lean(),
    Plan.findOne(tenantFilter(request, { _id: s.planId })).select("name").lean(),
    Payment.find(tenantFilter(request, { voided: { $ne: true }, subscriptionId: s._id })).select("amountPaid amountDue paymentDate receiptNumber method").sort({ paymentDate: 1 }).lean(),
  ]);
  const amountDue = s.renewalHistory.reduce((sum, term) => sum + term.planSnapshot.agreedPrice, 0);
  const amountPaid = payments.reduce((sum, payment) => sum + payment.amountPaid, 0);
  return { ...s, _id: String(s._id), memberId: String(s.memberId), planId: String(s.planId), member, plan, status: deriveSubscriptionStatus(s), amountDue, amountPaid, balance: Math.max(0, amountDue - amountPaid), paymentStatus: amountPaid >= amountDue ? "paid" : amountPaid ? "partial" : "pending", payments };
}

export async function GET(request) {
  const auth = await requireApiUser(request); if (auth) return auth;
  try {
    const params = new URL(request.url).searchParams;
    const page = Number(params.get("page") || 1); const requestedLimit = Number(params.get("limit") || 10);
    const search = (params.get("search") || "").trim(); const status = (params.get("status") || "all").toLowerCase();
    if (!Number.isInteger(page) || page < 1) return errorResponse("Page must be a positive whole number.", 400, { page: "Enter a valid page." });
    if (!Number.isInteger(requestedLimit) || requestedLimit < 1) return errorResponse("Limit must be a positive whole number.", 400, { limit: "Enter a valid limit." });
    if (!["all", "pending", "active", "expired", "cancelled"].includes(status)) return errorResponse("Choose a valid status.", 400, { status: "Choose a valid status." });
    await connectToDatabase();
    const timezone = getRequestGymTimezone(request);
    const todayString = gymToday(new Date(), timezone);
    let filter = {};
    if (search) { const ids = await Member.find(tenantFilter(request, { $or: [{ fullName: new RegExp(escapeRegex(search), "i") }, { phone: new RegExp(escapeRegex(search), "i") }] })).distinct("_id"); filter.memberId = { $in: ids }; }
    if (status === "cancelled") filter.status = "cancelled";
    if (status !== "all" && status !== "cancelled") {
      const today = dateOnly(todayString);
      if (status === "pending") filter.startDate = { $gt: today };
      if (status === "active") { filter.startDate = { $lte: today }; filter.expiryDate = { $gte: today }; filter.status = { $ne: "cancelled" }; }
      if (status === "expired") { filter.expiryDate = { $lt: today }; filter.status = { $ne: "cancelled" }; }
    }
    const limit = Math.min(requestedLimit, 50);
    const [items, total] = await Promise.all([Subscription.find(tenantFilter(request, filter)).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), Subscription.countDocuments(tenantFilter(request, filter))]);
    return successResponse({ items: await Promise.all(items.map((item) => serialize(item, request))), total, page, limit, today: todayString });
  } catch (error) {
    if (error instanceof RequestBodyError) return requestBodyErrorResponse(error); console.error("Subscriptions API error:"); return errorResponse("Could not load subscriptions.", 500); }
}

export async function POST(request) {
  const auth = await requireApiUser(request); if (auth) return auth;
  let requestFingerprint;
  let requestKey;
  try {
    const body = await readJsonBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) return errorResponse("Request body must be a JSON object.", 400);
    const fields = {};
    for (const field of Object.keys(body)) if (!["memberId", "planId", "startDate", "agreedPrice", "amountPaid", "method", "paymentDate"].includes(field)) fields[field] = "This field cannot be changed.";
    if (!mongoose.isObjectIdOrHexString(body.memberId)) fields.memberId = "Choose a valid member.";
    if (!mongoose.isObjectIdOrHexString(body.planId)) fields.planId = "Choose a valid plan.";
    if (!isDateOnly(body.startDate)) fields.startDate = "Enter a valid start date.";
    if (body.agreedPrice != null && (!Number.isSafeInteger(body.agreedPrice) || body.agreedPrice < 1)) fields.agreedPrice = "Price must be a positive whole number of rupees.";
    if (body.amountPaid != null && (!Number.isSafeInteger(body.amountPaid) || body.amountPaid < 0 || body.amountPaid > MAX_MONEY_RUPEES)) fields.amountPaid = "Payment must be a whole number of rupees.";
    if (body.method != null && !methods.includes(body.method)) fields.method = "Choose a valid payment method.";
    const timezone = getRequestGymTimezone(request);
    const today = gymToday(new Date(), timezone);
    if (body.paymentDate != null && (!isDateOnly(body.paymentDate) || body.paymentDate > today)) fields.paymentDate = "Choose a valid payment date no later than today.";
    const key = request.headers.get("Idempotency-Key");
    requestKey = key;
    if (!isValidIdempotencyKey(key)) fields.idempotencyKey = "A valid request key is required.";
    if (Object.keys(fields).length) return errorResponse("Please correct the highlighted fields.", 400, fields);
    await connectToDatabase(); await Subscription.init(); await Payment.init();
    requestFingerprint = JSON.stringify({ memberId: body.memberId.toLowerCase(), planId: body.planId.toLowerCase(), startDate: body.startDate, agreedPrice: body.agreedPrice ?? null, amountPaid: body.amountPaid ?? 0, method: body.method || "", paymentDate: body.paymentDate || "" });
    const result = await runLedgerTransaction(async (session) => {
      const gymId = getRequestGymId(request);
    const scope = getRequestScope(request);
      const prior = await Subscription.findOne({ createKey: key, ...scope }).session(session);
      if (prior) {
        if (prior.createFingerprint !== requestFingerprint) throw Object.assign(new Error("This request key was already used for different subscription details."), { status: 409 });
        return { subscription: prior, duplicate: true };
      }
      const [member, plan] = await Promise.all([Member.findOne({ _id: body.memberId, ...scope }).session(session), Plan.findOne({ _id: body.planId, ...scope }).session(session)]);
      if (!member) throw Object.assign(new Error("The selected member was not found."), { status: 404, fields: { memberId: "Choose an existing member." } });
      if (member.isActive === false) throw Object.assign(new Error("Reactivate this member account before assigning a subscription."), { status: 409, fields: { memberId: "This member account is inactive." } });
      if (!plan || !plan.isActive) throw Object.assign(new Error("Choose an available active plan."), { status: 404, fields: { planId: "Choose an active plan." } });
      const agreedPrice = plan.price;
      if (body.agreedPrice != null && body.agreedPrice !== agreedPrice) throw Object.assign(new Error("Plan price changed or does not match. Refresh and retry."), { status: 400, fields: { agreedPrice: "Price must match the server plan price." } });
      const amountPaid = body.amountPaid ?? 0;
      if (amountPaid > agreedPrice) throw Object.assign(new Error("Amount paid cannot exceed the agreed price."), { status: 400, fields: { amountPaid: "Enter an amount at or below the agreed price." } });
      if (amountPaid > 0 && !body.method) throw Object.assign(new Error("Choose a payment method."), { status: 400, fields: { method: "A payment method is required when recording a payment." } });
      const startDate = body.startDate;
      const expiryDate = addDays(startDate, plan.durationDays - 1);
      const planSnapshot = { name: plan.name, durationDays: plan.durationDays, originalPrice: plan.price, agreedPrice };
      await lockMemberVersion(member, session, gymId);
      const existingSubscriptions = await Subscription.find({ memberId: member._id, ...scope }).session(session).lean();
      const hasCurrent = existingSubscriptions.some((entry) => ["active", "pending"].includes(deriveSubscriptionStatus(entry, today)));
      if (hasCurrent) throw Object.assign(new Error("This member already has a current subscription. Renew it instead of creating another."), { status: 409, fields: { memberId: "Renew the current subscription." } });
      const subscription = (await Subscription.create([{
        gymId, branchId: getRequestBranchId(request),
        memberId: member._id, planId: plan._id, startDate: dateOnly(startDate), expiryDate: dateOnly(expiryDate),
        originalPrice: plan.price, agreedPrice, planSnapshot, status: "pending", createKey: key, createFingerprint: requestFingerprint,
        renewalHistory: [{ renewalKey: key, requestFingerprint, planId: plan._id, planSnapshot, startDate: dateOnly(startDate), expiryDate: dateOnly(expiryDate) }],
      }], { session }))[0];
      if (amountPaid > 0) {
        const payment = (await Payment.create([{
          receivedBy: getRequestActorId(request),
          gymId, branchId: getRequestBranchId(request),
          memberId: member._id, planId: plan._id, subscriptionId: subscription._id, renewalKey: key,
          amountDue: agreedPrice, amountPaid, method: body.method, paymentDate: dateOnly(body.paymentDate || today),
          receiptNumber: await generateReceiptNumber({ ...scope }), idempotencyKey: key,
          requestFingerprint: JSON.stringify({ subscriptionId: String(subscription._id), renewalKey: key, amountPaid, method: body.method, paymentDate: body.paymentDate || today }),
        }], { session }))[0];
        await writeAuditLog({ gymId, actorId: getRequestActorId(request), action: "payment.created", resourceId: payment._id }, session);
        subscription.renewalHistory[0].paymentId = payment._id;
        const saved = await Subscription.updateOne({ _id: subscription._id, gymId }, { $set: { "renewalHistory.0.paymentId": payment._id } }, { session, runValidators: true });
        if (saved.modifiedCount !== 1) throw Object.assign(new Error("Subscription changed while recording payment."), { status: 409 });
      }
      await syncMemberSubscriptionFields(member, session, gymId, {
        planId: plan._id, startDate: dateOnly(startDate), expiryDate: dateOnly(expiryDate), membershipCancelled: false,
      }, { alreadyLocked: true, actorId: getRequestActorId(request) });
      return { subscription, duplicate: false };
    });
    return successResponse(await serialize(result.subscription, request), result.duplicate ? 200 : 201);
  } catch (error) {
    if (error instanceof RequestBodyError) return requestBodyErrorResponse(error);
    if (error instanceof SyntaxError) return errorResponse("Request body must be valid JSON.", 400);
    if (error?.status) return errorResponse(error.message, error.status, error.fields);
    const ledgerResponse = paymentLedgerErrorResponse(error, errorResponse);
    if (ledgerResponse) return ledgerResponse;
    if (error?.code === 11000) {
      try {
        const prior = await Subscription.findOne(tenantFilter(request, { createKey: requestKey }));
        if (prior && prior.createFingerprint === requestFingerprint) return successResponse(await serialize(prior, request), 200);
        if (prior) return errorResponse("This request key was already used for different subscription details.", 409);
      } catch { /* Preserve the safe conflict response below. */ }
      return errorResponse("This subscription request was already processed.", 409);
    }
    console.error("Subscriptions API error:"); return errorResponse("Could not create subscription.", 500);
  }
}
