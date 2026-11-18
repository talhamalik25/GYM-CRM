import { writeAuditLog } from "../../../../lib/auditLog.js";
import { readJsonBody, RequestBodyError, requestBodyErrorResponse } from "../../../../lib/requestBody.js";
import { withCapacityTransaction } from "../../../../lib/entitlements.js";
import mongoose from "mongoose";
import connectToDatabase from "../../../../lib/db";
import { getMembershipExpiryDate } from "../../../../lib/membersService";
import { errorResponse, successResponse } from "../../../../lib/planApiResponse";
import { handleMemberError, normalizeMemberPhone, serializeMember, validateMemberBody } from "../../../../lib/memberApiHelpers";
import Member from "../../../../models/Member";
import Plan from "../../../../models/Plan";
import Trainer from "../../../../models/Trainer";
import Subscription from "../../../../models/Subscription";
import { isTrainerId, validateTrainerAssignment } from "../../../../lib/trainerApiHelpers";
import { requireApiUser, getRequestActorId, getRequestGymId, tenantFilter, getRequestGymTimezone } from "../../../../lib/auth";
import { gymToday } from "../../../../lib/subscriptionRules.js";

function memberDate(value) {
  return new Date(`${value}T00:00:00.000Z`);
}

function dateString(value) {
  return new Date(value).toISOString().slice(0, 10);
}

export async function GET(_request, context) {
  const authResponse = await requireApiUser(_request);
  if (authResponse) return authResponse;
  try {
    const { id } = await context.params;
    if (!mongoose.isObjectIdOrHexString(id)) return errorResponse("Member id is invalid.", 400);
    await connectToDatabase();
    const member = await Member.findOne(tenantFilter(_request, { _id: id })).populate({ path: "planId", match: tenantFilter(_request), select: "name price" }).populate({ path: "trainerId", match: tenantFilter(_request), select: "fullName status" }).lean();
    if (!member) return errorResponse("Member was not found.", 404);
    const timezone = getRequestGymTimezone(_request);
    return successResponse(serializeMember(member, gymToday(new Date(), timezone)));
  } catch (error) {
    if (error instanceof RequestBodyError) return requestBodyErrorResponse(error);
    return handleMemberError(error);
  }
}

async function handlePATCH(request, context) {
  const authResponse = await requireApiUser(request);
  if (authResponse) return authResponse;
  try {
    const { id } = await context.params;
    if (!mongoose.isObjectIdOrHexString(id)) return errorResponse("Member id is invalid.", 400);
    const body = await readJsonBody(request);
    // A client-supplied expiry is never applied, even when other fields are updated.
    const { expiryDate: _clientExpiryDate, ...memberBody } = body || {};
    const validation = validateMemberBody(memberBody, { partial: true });
    if (validation) return errorResponse(validation.message, 400, validation.fields);
    if (memberBody.planId && !mongoose.isObjectIdOrHexString(memberBody.planId)) {
      return errorResponse("Plan id is invalid.", 400, { planId: "Choose a valid plan." });
    }

    await connectToDatabase();
    const current = await Member.findOne(tenantFilter(request, { _id: id }));
    if (!current) return errorResponse("Member was not found.", 404);

    const currentPlanId = String(current.planId);
    const nextPlanId = memberBody.planId || currentPlanId;
    const planChanged = nextPlanId !== currentPlanId;
    const startDateChanged = Boolean(memberBody.startDate && memberBody.startDate !== dateString(current.startDate));
    if ((planChanged || startDateChanged) && await Subscription.exists(tenantFilter(request, { memberId: current._id }))) {
      return errorResponse("This member has subscription billing history. Change membership terms through the subscription workflow.", 409, {
        planId: "Use the member's subscription to assign or renew a plan.",
        startDate: "Use the member's subscription to assign or renew membership dates.",
      });
    }
    const update = { ...memberBody };
    if (Object.hasOwn(memberBody, "trainerId")) {
      const trainerId = memberBody.trainerId || null;
      const trainer = trainerId && isTrainerId(trainerId) ? await Trainer.findOne(tenantFilter(request, { _id: trainerId })).select("status") : null;
      const trainerError = validateTrainerAssignment(trainerId, trainer, current.trainerId);
      if (trainerError) return errorResponse(trainerError.message, trainerError.status, { trainerId: trainerError.message });
      update.trainerId = trainerId;
    }

    if (memberBody.planId && planChanged || memberBody.startDate) {
      const plan = await Plan.findOne(tenantFilter(request, { _id: nextPlanId }));
      if (!plan) return errorResponse("The selected plan was not found.", 400, { planId: "Choose an available plan." });
      if (planChanged && !plan.isActive) return errorResponse("Only active plans can be assigned to a member.", 400, { planId: "Choose an active plan." });
      if (planChanged || startDateChanged) {
        const nextStartDate = memberBody.startDate || dateString(current.startDate);
        update.expiryDate = memberDate(getMembershipExpiryDate(nextStartDate, plan.durationDays));
      }
    }

    if (memberBody.phone) update.phone = normalizeMemberPhone(memberBody.phone);
    if (typeof memberBody.email === "string") update.email = memberBody.email.trim().toLowerCase();
    if (typeof memberBody.fullName === "string") update.fullName = memberBody.fullName.trim();
    if (typeof memberBody.notes === "string") update.notes = memberBody.notes.trim();
    if (memberBody.planId) update.planId = nextPlanId;
    if (memberBody.startDate) update.startDate = memberDate(memberBody.startDate);
    if (memberBody.dateOfBirth !== undefined) update.dateOfBirth = memberBody.dateOfBirth ? memberDate(memberBody.dateOfBirth) : null;

    delete update.gymId;
    delete update.branchId;
    const updated = await Member.findOneAndUpdate(tenantFilter(request, { _id: id }), update, { returnDocument: "after", runValidators: true }).populate({ path: "planId", match: tenantFilter(request), select: "name price" }).populate({ path: "trainerId", match: tenantFilter(request), select: "fullName status" }).lean();
    await writeAuditLog({ gymId: getRequestGymId(request), actorId: getRequestActorId(request), action: "member.edited", resourceId: updated._id, changedFields: Object.keys(update) });
    const timezone = getRequestGymTimezone(request);
    return successResponse(serializeMember(updated, gymToday(new Date(), timezone)));
  } catch (error) {
    if (error instanceof RequestBodyError) return requestBodyErrorResponse(error);
    if (error instanceof SyntaxError) return errorResponse("Request body must be valid JSON.", 400);
    return handleMemberError(error);
  }
}

export const PATCH = withCapacityTransaction(handlePATCH, "members");
