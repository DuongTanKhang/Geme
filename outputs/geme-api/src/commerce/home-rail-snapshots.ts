import { randomUUID } from "node:crypto";

export const HOME_RAIL_PAGE_SIZE = 12;
export const HOME_SUGGESTED_LIMIT = 200;
export type HomeRailKind = "new" | "suggested";
export type HomeRailScope = "all" | "JEWELRY" | "GEMSTONE";
type Snapshot = { id: string; kind: HomeRailKind; scope: HomeRailScope; day: string; ids: string[]; expires: number };

export function homeRailPage(ids: string[], page: number) {
  const start = (page - 1) * HOME_RAIL_PAGE_SIZE;
  return { ids: ids.slice(start, start + HOME_RAIL_PAGE_SIZE), hasMore: start + HOME_RAIL_PAGE_SIZE < ids.length };
}

export function mergeHomeSuggestionPools(jewelryIds: readonly string[], gemstoneIds: readonly string[], limit = HOME_SUGGESTED_LIMIT) {
  const pools = { JEWELRY: [...new Set(jewelryIds)], GEMSTONE: [...new Set(gemstoneIds)] };
  const offsets = { JEWELRY: 0, GEMSTONE: 0 };
  const pattern = ["JEWELRY", "GEMSTONE", "JEWELRY", "GEMSTONE", "JEWELRY"] as const;
  const result: string[] = [], seen = new Set<string>();
  function take(kind: keyof typeof pools) {
    while (offsets[kind] < pools[kind].length) {
      const id = pools[kind][offsets[kind]++];
      if (!seen.has(id)) { seen.add(id); return id; }
    }
    return null;
  }
  for (let i = 0; result.length < limit; i++) {
    const preferred = pattern[i % pattern.length];
    const id = take(preferred) ?? take(preferred === "JEWELRY" ? "GEMSTONE" : "JEWELRY");
    if (id === null) break;
    result.push(id);
  }
  return result;
}

// Keep old snapshots available to an in-progress rail when the daily list refreshes.
export class HomeRailSnapshots {
  private snapshots = new Map<string, Snapshot>();
  private latest = new Map<string, { id: string; expires: number }>();
  private loads = new Map<string, Promise<Snapshot>>();
  async get(kind: HomeRailKind, day: string, id: string | undefined, load: () => Promise<string[]>, scope: HomeRailScope = "all") {
    const now = Date.now();
    for (const [key, value] of this.snapshots) if (value.expires <= now) this.snapshots.delete(key);
    if (id) {
      const snapshot = this.snapshots.get(id);
      return snapshot && snapshot.kind === kind && snapshot.scope === scope ? snapshot : null;
    }
    const key = kind + ":" + scope + ":" + day;
    const current = this.latest.get(key);
    if (current && current.expires > now && this.snapshots.has(current.id)) return this.snapshots.get(current.id)!;
    const pending = this.loads.get(key);
    if (pending) return pending;
    const promise = load().then(ids => {
      const snapshot = { id: randomUUID(), kind, scope, day, ids: [...new Set(ids)], expires: Date.now() + 30 * 60_000 };
      this.snapshots.set(snapshot.id, snapshot);
      this.latest.set(key, { id: snapshot.id, expires: Date.now() + 5 * 60_000 });
      return snapshot;
    }).finally(() => this.loads.delete(key));
    this.loads.set(key, promise);
    return promise;
  }
}

// Sales come first. Prefer non-new products when filling the remaining places.
export async function buildHomeSuggestions(
  newIds: ReadonlySet<string>,
  readRank: (offset: number, size: number) => Promise<string[]>,
  readSuggestions: (offset: number, size: number) => Promise<string[]>,
  eligible: (ids: string[]) => Promise<string[]>,
  limit = 100,
) {
  const primary: string[] = [], deferred: string[] = [];
  const seen = new Set<string>();
  const size = 64;
  for (const read of [readRank, readSuggestions]) {
    for (let offset = 0; primary.length < limit; offset += size) {
      const ids = await read(offset, size);
      if (!ids.length) break;
      const fresh = [...new Set(ids)].filter(id => !seen.has(id));
      fresh.forEach(id => seen.add(id));
      const allowed = new Set(await eligible(fresh));
      for (const id of fresh) {
        if (!allowed.has(id)) continue;
        if (read === readSuggestions && newIds.has(id)) deferred.push(id);
        else if (primary.length < limit) primary.push(id);
      }
      if (ids.length < size) break;
    }
    if (primary.length >= limit) return primary.slice(0, limit);
  }
  return [...primary, ...deferred].slice(0, limit);
}
