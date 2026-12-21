import assert from "node:assert/strict";
import test from "node:test";
import { canTransitionOrder, isOrderStateTerminal } from "./order-state.js";
import { isReturnEligible } from "../operations/return-eligibility.js";

test("return eligibility requires a delivered order within the inclusive 24-hour window", () => {
  const now = Date.UTC(2026, 11, 15, 12);
  const delivered = (age: number) => ({ status: "DELIVERED", deliveredAt: new Date(now - age) });
  assert.equal(isReturnEligible(delivered(60_000), now), true);
  assert.equal(isReturnEligible(delivered(86_400_000), now), true);
  assert.equal(isReturnEligible(delivered(86_400_001), now), false);
  assert.equal(isReturnEligible(delivered(-1), now), false);
  assert.equal(isReturnEligible({ status: "DELIVERED", deliveredAt: null }, now), false);
  assert.equal(isReturnEligible({ status: "PROCESSING", deliveredAt: new Date(now) }, now), false);
  assert.equal(isReturnEligible({ status: "SHIPPING", carrierShipmentStatus: "DELIVERED", deliveredAt: new Date(now) }, now), true);
});

test("order state machine permits forward progress, cancellation before dispatch, and idempotent repeats", () => {
  assert.equal(canTransitionOrder("PENDING_PAYMENT", "PENDING_CONFIRMATION"), true);
  assert.equal(canTransitionOrder("PENDING_PAYMENT", "CANCELLED"), true);
  assert.equal(canTransitionOrder("PENDING_CONFIRMATION", "PROCESSING"), true);
  assert.equal(canTransitionOrder("PROCESSING", "SHIPPING"), true);
  assert.equal(canTransitionOrder("SHIPPING", "DELIVERED"), true);
  assert.equal(canTransitionOrder("PROCESSING", "DELIVERED", "CARRIER"), true);
  assert.equal(canTransitionOrder("PENDING_CONFIRMATION", "CANCELLED"), true);
  assert.equal(canTransitionOrder("PROCESSING", "PROCESSING"), true);
});

test("order state machine rejects regressions, reopening cancelled orders, and direct cancellation after delivery", () => {
  assert.equal(canTransitionOrder("PENDING_CONFIRMATION", "PENDING_PAYMENT"), false);
  assert.equal(canTransitionOrder("SHIPPING", "PROCESSING"), false);
  assert.equal(canTransitionOrder("SHIPPING", "CANCELLED"), false);
  assert.equal(canTransitionOrder("DELIVERED", "CANCELLED"), false);
  assert.equal(canTransitionOrder("CANCELLED", "PROCESSING"), false);
  assert.equal(canTransitionOrder("PENDING_CONFIRMATION", "DELIVERED", "CARRIER"), false);
  assert.equal(isOrderStateTerminal("DELIVERED"), true);
  assert.equal(isOrderStateTerminal("CANCELLED"), true);
});
