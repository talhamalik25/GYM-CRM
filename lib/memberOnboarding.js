import { createHash } from "node:crypto";
import { normalizeMemberPhone } from "./memberApiHelpers.js";
import { isValidIdempotencyKey } from "./paymentRules.js";

// Called only after member input validation. Do not include mutable catalog prices.
export function memberOnboardingRequest(body, requestKey) {
  if (requestKey !== null && requestKey !== undefined && !isValidIdempotencyKey(requestKey)) {
    throw Object.assign(new Error("A valid request key is required."), { status: 400 });
  }
  const canonical = JSON.stringify({
    fullName: body.fullName.trim(), phone: normalizeMemberPhone(body.phone),
    email: body.email?.trim().toLowerCase() || "", gender: body.gender,
    dateOfBirth: body.dateOfBirth || "", planId: body.planId?.toLowerCase() || "",
    trainerId: body.trainerId?.toLowerCase() || "", startDate: body.startDate || "",
    notes: body.notes?.trim() || "",
  });
  const fingerprint = createHash("sha256").update(canonical).digest("hex");
  // Older clients send no key. Their canonical request remains safely replayable.
  const identity = requestKey == null ? `body:${fingerprint}` : `key:${requestKey}`;
  const createKey = `member-onboarding:${createHash("sha256").update(identity).digest("hex")}`;
  return { createKey, fingerprint };
}
