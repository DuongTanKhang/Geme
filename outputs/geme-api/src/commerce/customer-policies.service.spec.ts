import assert from "node:assert/strict";
import test from "node:test";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { CUSTOMER_POLICY_DEFAULTS } from "./policy-defaults.js";
import { CustomerPoliciesService } from "./customer-policies.service.js";

function makeService(initial?: unknown) {
  let value: unknown = initial;
  let updatedAt = new Date("2026-01-01T00:00:00Z");
  const prisma = {
    siteSetting: {
      upsert: async (args: any) => {
        if (value === undefined) value = args.create.value;
        if (args.update?.value !== undefined) value = args.update.value;
        return { value, updatedAt };
      },
      updateMany: async (args: any) => {
        if (+args.where.updatedAt !== +updatedAt) return { count: 0 };
        value = args.data.value;
        updatedAt = args.data.updatedAt;
        return { count: 1 };
      },
    },
  };
  return new CustomerPoliciesService(prisma as any);
}

test("draft policy is not exposed as registration consent text", async () => {
  const service = makeService();
  const policy = await service.registrationPrivacyPolicy();
  assert.equal(policy.status, "DRAFT");
  assert.equal(policy.content, "");
});

test("legacy policies retain their content and status and new terms remain private", async () => {
  const old = CUSTOMER_POLICY_DEFAULTS.slice(0, 5).map((p, i) => ({ ...p, title: `Tên ${i}`, content: `Nội dung ${i}`, status: "PUBLISHED" }));
  const service = makeService(old);
  const rows = await service.list();
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.slice(0, 5).map(({ slug, title, content, status }) => ({ slug, title, content, status })),
    old.map(({ slug, title, content, status }) => ({ slug, title, content, status })));
  assert.equal(rows[5].status, "DRAFT");
  assert.equal((await service.publicPolicy("dieu-khoan-su-dung")).content, "");
  await assert.rejects(() => service.publicPolicy("unknown"), NotFoundException);
});

test("partial saves preserve other policies and reject stale revisions", async () => {
  const service = makeService();
  const before = await service.list();
  const revision = before[0].updatedAt.toISOString();
  await service.save([{ slug: "dieu-khoan-su-dung", title: "Điều khoản", content: "## Nội dung đã duyệt\n\nVăn bản.", status: "PUBLISHED" }], revision);
  assert.equal((await service.publicPolicy("dieu-khoan-su-dung")).content, "## Nội dung đã duyệt\n\nVăn bản.");
  assert.equal((await service.list())[0].content, before[0].content);
  await assert.rejects(() => service.save([{ slug: "mua-hang", title: "Cũ" }], revision), ConflictException);
  const next = await service.list();
  await service.save([{ slug: "dieu-khoan-su-dung", content: "Bản mới", status: "DRAFT" }], next[0].updatedAt.toISOString());
  assert.equal((await service.publicPolicy("dieu-khoan-su-dung")).content, "");
});

test("publication rejects empty content and legal placeholders without saving", async () => {
  const service = makeService();
  const before = await service.list();
  const revision = before[0].updatedAt.toISOString();
  for (const content of ["  ", before[5].content]) {
    await assert.rejects(() => service.save([{ slug: "dieu-khoan-su-dung", content, status: "PUBLISHED" }], revision), BadRequestException);
  }
  assert.equal((await service.list())[5].content, before[5].content);
});

test("published privacy policy is returned for registration consent", async () => {
  const policies = CUSTOMER_POLICY_DEFAULTS.map((policy) => ({ ...policy, status: policy.slug === "bao-mat" ? "PUBLISHED" : "DRAFT", content: `Nội dung ${policy.slug}` }));
  const service = makeService(policies);
  const policy = await service.registrationPrivacyPolicy();
  assert.equal(policy.status, "PUBLISHED");
  assert.equal(policy.content, "Nội dung bao-mat");
});

test("policy save rejects unknown slugs without writing them", async () => {
  const service = makeService();
  await assert.rejects(() => service.save([{ slug: "unknown", title: "x", content: "x" }]), BadRequestException);
});
