import { Injectable, OnModuleDestroy, ServiceUnavailableException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { redisConnectionOptions } from "../queue/redis-connection.js";
import { GmcCatalogReadinessService } from "./gmc-catalog-readiness.service.js";

type PriceResult = Awaited<ReturnType<GmcCatalogReadinessService["posPrices"]>>;
type Job = {
  id: string;
  state: "running" | "completed" | "failed";
  progress: { read: number; total: number | null };
  startedAt: string;
  checkedAt?: string;
  total?: number;
  results?: PriceResult["results"];
  error?: string;
};

const lockKey = "geme:gmc:pos-price-check:lock";
const stateKey = "geme:gmc:pos-price-check:state";
const leaseMs = 120000;
const stateTtl = 3600;
// Only the owner may update state or release the lease.
const saveScript = `
  if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
  redis.call('PEXPIRE', KEYS[1], ARGV[2])
  redis.call('SET', KEYS[2], ARGV[3], 'EX', ARGV[4])
  return 1
`;
const releaseScript = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0`;

@Injectable()
export class GmcPosPriceCheckJob implements OnModuleDestroy {
  private readonly redis = new Redis({ ...redisConnectionOptions(), lazyConnect: true, connectTimeout: 5000, commandTimeout: 5000 });
  constructor(private readonly readiness: GmcCatalogReadinessService) {}
  onModuleDestroy() { this.redis.disconnect(); }

  async status(): Promise<Job | { state: "idle" }> {
    try {
      const raw = await this.redis.get(stateKey);
      if (!raw) return { state: "idle" };
      const job = JSON.parse(raw) as Job;
      if (job.state === "running" && await this.redis.get(lockKey) !== job.id) {
        return { ...job, state: "failed", error: "Lượt tra đã gián đoạn. Vui lòng tra lại." };
      }
      return job;
    } catch {
      throw new ServiceUnavailableException("Không đọc được trạng thái tra giá. Vui lòng thử lại.");
    }
  }

  async start(): Promise<Job | { state: "idle" }> {
    const job: Job = { id: randomUUID(), state: "running", progress: { read: 0, total: null }, startedAt: new Date().toISOString() };
    try {
      if (await this.redis.set(lockKey, job.id, "PX", leaseMs, "NX") !== "OK") {
        const current = await this.status();
        return current.state === "idle" ? job : current;
      }
      if (!await this.save(job)) throw new Error("Lease lost");
    } catch {
      await this.redis.eval(releaseScript, 1, lockKey, job.id).catch(() => {});
      throw new ServiceUnavailableException("Chưa khởi động được lượt tra giá. Vui lòng thử lại.");
    }
    void this.run(job);
    return job;
  }

  private async save(job: Job) {
    return Number(await this.redis.eval(saveScript, 2, lockKey, stateKey, job.id, leaseMs, JSON.stringify(job), stateTtl)) === 1;
  }
  private async run(job: Job) {
    let saving = false;
    const heartbeat = setInterval(() => {
      if (saving) return;
      saving = true;
      void this.save(job).catch(() => false).finally(() => { saving = false; });
    }, 5000);
    heartbeat.unref();
    try {
      const result = await this.readiness.posPrices(progress => { job.progress = progress; });
      Object.assign(job, result, { state: "completed" });
      await this.save(job);
    } catch (error) {
      job.state = "failed";
      job.error = error instanceof Error ? error.message : "Không tra được giá POS365.";
      await this.save(job).catch(() => false);
    } finally {
      clearInterval(heartbeat);
      await this.redis.eval(releaseScript, 1, lockKey, job.id).catch(() => {});
    }
  }
}
