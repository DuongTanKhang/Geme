import { HttpException, Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { PrismaService } from "../prisma/prisma.service.js";
import { redisConnectionOptions } from "../queue/redis-connection.js";
import { GmcCatalogSyncService } from "./gmc-catalog-sync.service.js";
import { MerchantApiService } from "./merchant-api.service.js";

const lockKey = "geme:gmc:catalog-worker";
const leaseMs = 120_000;
const release = "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end return 0";
const renew = "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('pexpire',KEYS[1],ARGV[2]) end return 0";
export const gmcOfferDigest = (item: unknown) => createHash("sha256").update(JSON.stringify(item)).digest("hex");
export function gmcRecentlySubmitted(previous: { createdAt: Date; after: unknown } | null, digest: string, now: number) {
  if (!previous) return false;
  const age = now - previous.createdAt.getTime();
  const last = previous.after as { digest?: string; failed?: boolean; retryAt?: number } | null;
  if (last?.digest === digest && typeof last.retryAt === "number") return now < last.retryAt;
  return last?.digest === digest && age < (last.failed ? 60 * 60_000 : 24 * 60 * 60_000);
}

export function gmcRetryDecision(error: unknown, attempt: number) {
  const response = error instanceof HttpException ? error.getResponse() : null;
  const providerStatus = response && typeof response === "object" && "providerStatus" in response ? Number(response.providerStatus) : 0;
  const status = providerStatus || (error instanceof HttpException ? error.getStatus() : 0);
  const productError = [400, 404, 409, 422].includes(status);
  const delay = productError ? 24 * 60 * 60_000 : Math.min(6 * 60 * 60_000, 5 * 60_000 * 2 ** Math.min(Math.max(attempt - 1, 0), 7));
  // A timeout can arrive after Google accepted the request.
  return { status, pauseBatch: !productError, delay: status === 0 || status === 502 ? Math.max(delay, 60 * 60_000) : delay };
}

@Injectable()
export class GmcCatalogWorker implements OnModuleInit, OnModuleDestroy {
  private readonly redis = process.env.REDIS_URL?.trim()
    ? new Redis({ ...redisConnectionOptions(), lazyConnect: true, connectTimeout: 5000, commandTimeout: 5000 }) : null;
  private timer?: NodeJS.Timeout;
  private initial?: NodeJS.Timeout;
  private followup?: NodeJS.Timeout;
  private running = false;
  constructor(private readonly prisma: PrismaService, private readonly sync: GmcCatalogSyncService, private readonly merchant: MerchantApiService) {}
  private enabled() { return process.env.GMC_CATALOG_AUTOSYNC_ENABLED?.trim().toLowerCase() === "true"; }
  onModuleInit() {
    if (!this.enabled()) return;
    this.initial = setTimeout(() => void this.run(), 30_000);
    this.timer = setInterval(() => void this.run(), 5 * 60_000);
    this.initial.unref(); this.timer.unref();
  }
  onModuleDestroy() {
    if (this.initial) clearTimeout(this.initial);
    if (this.followup) clearTimeout(this.followup);
    if (this.timer) clearInterval(this.timer);
    this.redis?.disconnect();
  }
  async status() {
    const last = await this.prisma.auditLog.findFirst({
      where: { entityType: "GMC_CATALOG_WORKER", action: "GMC_WORKER_FINISHED" },
      orderBy: { createdAt: "desc" }, select: { createdAt: true, after: true },
    });
    const configured = Boolean(this.redis && /^\d+$/.test(process.env.GMC_CATALOG_DATA_SOURCE_ID?.trim() || ""));
    return { enabled: this.enabled() && configured, configured, running: this.running, intervalMinutes: 5, lastRun: last };
  }
  async run() {
    if (!this.enabled() || this.running || !this.redis) return;
    this.running = true;
    const token = randomUUID();
    let acquired = false, lost = false;
    let heartbeat: NodeJS.Timeout | undefined;
    let accepted = 0, failed = 0, skipped = 0;
    try {
      acquired = (await this.redis.set(lockKey, token, "PX", leaseMs, "NX")) === "OK";
      if (!acquired) return;
      heartbeat = setInterval(() => {
        void this.redis!.eval(renew, 1, lockKey, token, leaseMs).then(n => { if (Number(n) !== 1) lost = true; }).catch(() => { lost = true; });
      }, 30_000);
      heartbeat.unref();
      const plan = await this.sync.plan();
      if (!plan.insertSourceConfigured) throw Error("Chưa xác minh nguồn API GEME.");
      const previous = await this.prisma.auditLog.findMany({
        where: { entityType: "GMC_CATALOG_WORKER_OFFER", createdAt: { gte: new Date(Date.now() - 24 * 60 * 60_000) } },
        orderBy: { createdAt: "desc" }, select: { entityId: true, createdAt: true, after: true },
      });
      const latest = new Map<string, typeof previous[number]>();
      for (const row of previous) if (row.entityId && !latest.has(row.entityId)) latest.set(row.entityId, row);
      const candidates = plan.eligible.filter(item => !gmcRecentlySubmitted(latest.get(item.id) || null, gmcOfferDigest(item), Date.now()));
      skipped = plan.eligible.length - candidates.length;
      for (const item of candidates.slice(0, 50)) {
        if (lost) throw Error("Mất khóa đồng bộ.");
        const digest = gmcOfferDigest(item);
        await this.prisma.auditLog.create({ data: { entityType: "GMC_CATALOG_WORKER_OFFER", entityId: item.id,
          action: "GMC_WORKER_SUBMITTED", after: { digest, source: item.source } } });
        try {
          await this.merchant.writeOwnedCatalogOffer(item);
          accepted++;
          await this.prisma.auditLog.create({ data: { entityType: "GMC_CATALOG_WORKER_OFFER", entityId: item.id,
            action: "GMC_WORKER_ACCEPTED", after: { digest, source: item.source } } });
        } catch (error) {
          failed++;
          const previousAttempt = latest.get(item.id)?.after as { digest?: string; attempt?: number } | undefined;
          const attempt = previousAttempt?.digest === digest ? (previousAttempt.attempt || 0) + 1 : 1;
          const retry = gmcRetryDecision(error, attempt);
          await this.prisma.auditLog.create({ data: { entityType: "GMC_CATALOG_WORKER_OFFER", entityId: item.id,
            action: "GMC_WORKER_RETRY_SCHEDULED", after: { digest, source: item.source, failed: true, attempt,
              providerStatus: retry.status, retryAt: Date.now() + retry.delay } } });
          if (retry.pauseBatch) break;
        }
      }
      await this.record({ accepted, failed, skipped, remaining: Math.max(0, candidates.length - accepted - failed) });
      if (accepted === 50 && !failed && candidates.length > accepted && !lost) {
        if (this.followup) clearTimeout(this.followup);
        this.followup = setTimeout(() => void this.run(), 10_000);
        this.followup.unref();
      }
    } catch (error) {
      if (acquired) await this.record({ accepted, failed, skipped, error: error instanceof Error ? error.message.slice(0, 300) : "Không đồng bộ được GMC." }).catch(() => {});
    } finally {
      if (heartbeat) clearInterval(heartbeat);
      if (acquired) await this.redis?.eval(release, 1, lockKey, token).catch(() => {});
      this.running = false;
    }
  }
  private record(after: Record<string, number | string>) {
    return this.prisma.auditLog.create({ data: { entityType: "GMC_CATALOG_WORKER", action: "GMC_WORKER_FINISHED", after } });
  }
}
