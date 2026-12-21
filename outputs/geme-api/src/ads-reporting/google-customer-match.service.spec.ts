import test from "node:test";
import assert from "node:assert/strict";
import { BadGatewayException } from "@nestjs/common";
import { GoogleCustomerMatchService } from "./google-customer-match.service.js";
import { customerMatchEmailHash } from "./google-customer-match.rules.js";

function fixture(failure?: Error) {
  const hash = customerMatchEmailHash("valid@example.com")!;
  const rows = [
    { id: "1", customerId: "c1", audienceId: "12", emailHash: hash },
    { id: "2", customerId: "c2", audienceId: "12", emailHash: customerMatchEmailHash("revoked@example.com")! },
  ];
  const updates: any[] = [], deleted: any[] = [], calls: any[] = [];
  const prisma = {
    googleCustomerMatchMember: {
      findMany: async ({ where }: any) => where.claimId ? rows : rows.map(({ id, audienceId }) => ({ id, audienceId })),
      updateMany: async (q: any) => { updates.push(q); return { count: 2 }; },
      deleteMany: async (q: any) => { deleted.push(q); return { count: 1 }; },
    },
    customer: { findMany: async () => [{ id: "c1", authSubjectId: "verified", email: "valid@example.com",
      status: "ACTIVE", googleAdsConsentAt: new Date(), googleAdsConsentRevokedAt: null }] },
  };
  const dm = { destination: () => ({ productDestinationId: "12" }), call: async (...args: any[]) => {
    calls.push(args); if (failure) throw failure; return { requestId: "request-1" };
  } };
  return { service: new GoogleCustomerMatchService(prisma as any, dm as any), updates, deleted, calls, hash };
}
test("upload rechecks consent and sends only hashed identifiers", async () => {
  const f = fixture();
  await (f.service as any).submit("ADD", "1234567890");
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.calls[0][2].audienceMembers, [{ compositeData: { userData: { userIdentifiers: [{ emailAddress: f.hash }] } } }]);
  assert.equal(f.deleted.length, 1);
  assert.equal(f.updates.at(-1).data.state, "ADD_PROCESSING");
});
test("ambiguous upload errors are not silently retried", async () => {
  const f = fixture(new Error("timeout"));
  await (f.service as any).submit("ADD", "1234567890");
  assert.equal(f.updates.at(-1).data.state, "ADD_UNKNOWN");
});
test("a rejected request is marked failed", async () => {
  const f = fixture(new BadGatewayException({ upstreamStatus: 403 }));
  await (f.service as any).submit("ADD", "1234567890");
  assert.equal(f.updates.at(-1).data.state, "ADD_FAILED");
});
