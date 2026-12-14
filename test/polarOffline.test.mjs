import test from "node:test";
import assert from "node:assert/strict";

// Prueba de la lógica pura de gracia offline (7 días) y vigencia conocida
const OFFLINE_GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;

function evaluateOfflineEntitlements(cached, nowMs) {
  const ageMs = nowMs - cached.updatedAt;
  const graceExceeded = ageMs > OFFLINE_GRACE_PERIOD_MS;
  const validityExceeded = cached.validUntil !== null && cached.validUntil <= nowMs;

  if (cached.entitlements.is_premium && (graceExceeded || validityExceeded)) {
    return {
      is_premium: false,
      tier: "free",
      offlineExpired: true,
    };
  }
  return {
    is_premium: cached.entitlements.is_premium,
    tier: cached.entitlements.tier,
    offlineExpired: false,
  };
}

test("offline grace period preserves Pro within 7 days and valid period", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  const threeDaysAgo = now - 3 * 24 * 60 * 60 * 1000;
  const futurePeriod = now + 20 * 24 * 60 * 60 * 1000;

  const res = evaluateOfflineEntitlements(
    {
      updatedAt: threeDaysAgo,
      validUntil: futurePeriod,
      entitlements: { is_premium: true, tier: "pro" },
    },
    now,
  );
  assert.equal(res.is_premium, true);
  assert.equal(res.tier, "pro");
  assert.equal(res.offlineExpired, false);
});

test("offline grace period expires Pro after 7 days without verification", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  const eightDaysAgo = now - 8 * 24 * 60 * 60 * 1000;
  const futurePeriod = now + 20 * 24 * 60 * 60 * 1000;

  const res = evaluateOfflineEntitlements(
    {
      updatedAt: eightDaysAgo,
      validUntil: futurePeriod,
      entitlements: { is_premium: true, tier: "pro" },
    },
    now,
  );
  assert.equal(res.is_premium, false);
  assert.equal(res.tier, "free");
  assert.equal(res.offlineExpired, true);
});

test("offline validity expires immediately when subscription period end passes", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  const oneHourAgo = now - 60 * 60 * 1000;
  const expiredPeriod = now - 5 * 60 * 1000;

  const res = evaluateOfflineEntitlements(
    {
      updatedAt: oneHourAgo,
      validUntil: expiredPeriod,
      entitlements: { is_premium: true, tier: "pro" },
    },
    now,
  );
  assert.equal(res.is_premium, false);
  assert.equal(res.tier, "free");
  assert.equal(res.offlineExpired, true);
});
