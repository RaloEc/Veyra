import test from "node:test";
import assert from "node:assert/strict";
import {
  extractExternalUserId,
  getPolarEnvConfig,
  isAllowedReturnUrl,
  isValidUuid,
  mapPolarSubscriptionToVeyra,
  normalizePolarStatus,
  resolveProductIdForPlan,
  shouldApplySubscriptionEvent,
} from "../polar.ts";

const VALID_UUID = "11111111-2222-4333-8444-555555555555";
const MONTHLY_PROD = "prod_monthly_123";
const YEARLY_PROD = "prod_yearly_456";

test("getPolarEnvConfig defaults to sandbox and parses allowlists", () => {
  const cfg = getPolarEnvConfig(() => undefined);
  assert.equal(cfg.environment, "sandbox");
  assert.ok(cfg.allowedReturnUrls.includes("veyra://billing/return"));

  const prodCfg = getPolarEnvConfig((k) => {
    const map = {
      POLAR_ENVIRONMENT: "production",
      POLAR_ACCESS_TOKEN: "tok",
      POLAR_WEBHOOK_SECRET: "sec",
      POLAR_PRODUCT_ID_PRO_MONTHLY: MONTHLY_PROD,
      POLAR_PRODUCT_ID_PRO_YEARLY: YEARLY_PROD,
    };
    return map[k];
  });
  assert.equal(prodCfg.environment, "production");
  assert.equal(resolveProductIdForPlan("monthly", prodCfg), MONTHLY_PROD);
  assert.equal(resolveProductIdForPlan("yearly", prodCfg), YEARLY_PROD);
  assert.equal(resolveProductIdForPlan("lifetime", prodCfg), null);
});

test("isAllowedReturnUrl prevents open redirects", () => {
  const allowed = ["veyra://billing/return", "https://veyra-lake.vercel.app/"];
  assert.equal(isAllowedReturnUrl("veyra://billing/return?status=success", allowed), true);
  assert.equal(isAllowedReturnUrl("https://veyra-lake.vercel.app/billing/return", allowed), true);
  assert.equal(isAllowedReturnUrl("https://evil.com/steal", allowed), false);
  assert.equal(isAllowedReturnUrl("javascript:alert(1)", allowed), false);
  assert.equal(isAllowedReturnUrl("", allowed), false);
});

test("extractExternalUserId validates UUID from customer or metadata", () => {
  assert.equal(
    extractExternalUserId({ id: "sub_1", status: "active", customer: { externalId: VALID_UUID } }),
    VALID_UUID,
  );
  assert.equal(
    extractExternalUserId({ id: "sub_2", status: "active", metadata: { supabase_user_id: VALID_UUID } }),
    VALID_UUID,
  );
  assert.equal(
    extractExternalUserId({ id: "sub_3", status: "active", customer: { externalId: "not-a-uuid" } }),
    null,
  );
  assert.equal(isValidUuid(VALID_UUID), true);
  assert.equal(isValidUuid("1234"), false);
});

test("mapPolarSubscriptionToVeyra handles all subscription lifecycle states", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  const future = "2027-01-10T12:00:00.000Z";
  const past = "2026-11-10T12:00:00.000Z";
  const allowed = [MONTHLY_PROD, YEARLY_PROD];

  // Active within period => pro
  const active = mapPolarSubscriptionToVeyra(
    { id: "sub_1", status: "active", productId: MONTHLY_PROD, currentPeriodEnd: future },
    { now, allowedProductIds: allowed },
  );
  assert.equal(active.tier, "pro");
  assert.equal(active.status, "active");

  // Trialing within trial_end => pro
  const trialing = mapPolarSubscriptionToVeyra(
    { id: "sub_2", status: "trialing", productId: YEARLY_PROD, trialEnd: future },
    { now, allowedProductIds: allowed },
  );
  assert.equal(trialing.tier, "pro");
  assert.equal(trialing.status, "trialing");

  // Canceled with cancel_at_period_end & future period end => keeps pro until period end
  const canceledFuture = mapPolarSubscriptionToVeyra(
    {
      id: "sub_3",
      status: "canceled",
      productId: MONTHLY_PROD,
      currentPeriodEnd: future,
      cancelAtPeriodEnd: true,
    },
    { now, allowedProductIds: allowed },
  );
  assert.equal(canceledFuture.tier, "pro");
  assert.equal(canceledFuture.cancel_at_period_end, true);

  // Canceled with past period end => free
  const canceledPast = mapPolarSubscriptionToVeyra(
    {
      id: "sub_4",
      status: "canceled",
      productId: MONTHLY_PROD,
      currentPeriodEnd: past,
      cancelAtPeriodEnd: true,
    },
    { now, allowedProductIds: allowed },
  );
  assert.equal(canceledPast.tier, "free");

  // Revoked => immediately free even if currentPeriodEnd is in future
  const revoked = mapPolarSubscriptionToVeyra(
    { id: "sub_5", status: "revoked", productId: MONTHLY_PROD, currentPeriodEnd: future },
    { now, allowedProductIds: allowed },
  );
  assert.equal(revoked.tier, "free");
  assert.equal(revoked.status, "revoked");

  // Polar real subscription.revoked payload: status="canceled" with ended_at <= now and future current_period_end
  const polarRevoked = mapPolarSubscriptionToVeyra(
    {
      id: "sub_5b",
      status: "canceled",
      product_id: MONTHLY_PROD,
      current_period_end: future,
      ended_at: "2026-12-10T11:59:00.000Z",
      cancel_at_period_end: false,
    },
    { now, allowedProductIds: allowed, eventType: "subscription.revoked" },
  );
  assert.equal(polarRevoked.tier, "free");
  assert.equal(polarRevoked.status, "revoked");

  // Incomplete / Unpaid => free
  assert.equal(
    mapPolarSubscriptionToVeyra(
      { id: "sub_6", status: "incomplete", productId: MONTHLY_PROD },
      { now, allowedProductIds: allowed },
    ).tier,
    "free",
  );
  assert.equal(
    mapPolarSubscriptionToVeyra(
      { id: "sub_7", status: "unpaid", productId: MONTHLY_PROD },
      { now, allowedProductIds: allowed },
    ).tier,
    "free",
  );

  // Past due => grants 3-day grace period, preserves existing grace if present
  const pastDueNew = mapPolarSubscriptionToVeyra(
    { id: "sub_8", status: "past_due", productId: MONTHLY_PROD },
    { now, allowedProductIds: allowed },
  );
  assert.equal(pastDueNew.tier, "pro");
  assert.equal(pastDueNew.grace_period_ends_at, "2026-12-13T12:00:00.000Z");

  const pastDueExpiredGrace = mapPolarSubscriptionToVeyra(
    { id: "sub_8", status: "past_due", productId: MONTHLY_PROD },
    { now, existingGracePeriodEndsAt: past, allowedProductIds: allowed },
  );
  assert.equal(pastDueExpiredGrace.tier, "free");

  // Unauthorized product ID => never grants pro
  const unauthorizedProd = mapPolarSubscriptionToVeyra(
    { id: "sub_9", status: "active", productId: "prod_unknown", currentPeriodEnd: future },
    { now, allowedProductIds: allowed },
  );
  assert.equal(unauthorizedProd.tier, "free");
});

test("shouldApplySubscriptionEvent rejects older out-of-order events", () => {
  assert.equal(
    shouldApplySubscriptionEvent("2026-12-10T12:00:00.000Z", "2026-12-10T11:59:00.000Z"),
    false,
  );
  assert.equal(
    shouldApplySubscriptionEvent("2026-12-10T12:00:00.000Z", "2026-12-10T12:05:00.000Z"),
    true,
  );
  assert.equal(shouldApplySubscriptionEvent(null, "2026-12-10T12:05:00.000Z"), true);
  assert.equal(normalizePolarStatus("UNKNOWN_STATUS"), "expired");
});
