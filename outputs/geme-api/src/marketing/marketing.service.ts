import { BadRequestException, Injectable } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { vietnamDay, spendPlatforms, spendSources } from "../ads-reporting/ads-spend-sync.service.js";
import { mergeAdsSpend } from "./ads-spend-merge.js";
import { clickThroughRate, marketingRatios } from "./marketing-metrics.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PAID_PAYMENT_STATES = ["PAID", "PARTIALLY_REFUNDED"] as const;
const MAX_RANGE_DAYS = 366;
const DIRECT_SOURCE = "Không nhận diện được nguồn";
const LEGACY_DIRECT_SOURCES = new Set(["trực tiếp / chưa gắn nguồn", "truy cập trực tiếp", "direct / none", "(direct)"]);

function label(value: unknown, maximum: number) {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/\s+/g, " ");
  if (!normalized || normalized.length > maximum || /[\u0000-\u001f\u007f]/u.test(normalized) || normalized.includes("@")) return null;
  return normalized;
}

function sourceLabel(value: unknown) {
  const normalized = label(value, 120);
  if (!normalized) return null;
  const key = normalized.toLocaleLowerCase("vi");
  if (LEGACY_DIRECT_SOURCES.has(key) || /^(direct|none|\(none\))$/.test(key)) return DIRECT_SOURCE;
  if (/^(www\.)?(facebook|fb|meta|l|m)\.(com|vn)$/i.test(key)) return "Facebook";
  if (/^(www\.)?(instagram|ig)\.(com|vn)$/i.test(key)) return "Instagram";
  if (/^(facebook|fb|meta)(\s+ads?)?$/.test(key)) return "Facebook";
  if (/^(instagram|ig)(\s+ads?)?$/.test(key)) return "Instagram";
  if (/^(google ads|googleads|adwords)$/.test(key)) return "Google Ads";
  if (/^google(\s+search)?$/.test(key) || /^(www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(key)) return "Google";
  if (/^(chatgpt|openai) ads$/.test(key)) return "ChatGPT Ads";
  if (/^(chatgpt|openai)(\s+ads?)?$/.test(key)) return "ChatGPT";
  if (/^(tiktok|tt)(\s+ads?)?$/.test(key)) return "TikTok";
  if (/^youtube(\s+(ads?|search))?$/.test(key)) return "YouTube";
  if (/^zalo(\s+ads?)?$/.test(key)) return "Zalo";
  return normalized;
}

function reportSource(value: string | null) {
  const normalized = value?.trim() || "";
  if (!normalized || LEGACY_DIRECT_SOURCES.has(normalized.toLocaleLowerCase("vi")) || /^(direct|none|\(direct\)|\(none\))$/i.test(normalized)) return DIRECT_SOURCE;
  return sourceLabel(normalized) || normalized;
}

function isKnownSource(value: string | null) {
  return Boolean(value && reportSource(value) !== DIRECT_SOURCE);
}

function resolveAttribution(source: string | null, medium: string | null, referrerHost: string | null) {
  const inferred = classifyReferrer(referrerHost);
  const normalizedSource = reportSource(source);
  if (/^(cpc|ppc|paid|paid_search|paid-search|paid-social|paid_social|display|cpm|ads)$/i.test(medium || "")) {
    if (normalizedSource === "Google") return { source: "Google Ads", medium };
    if (normalizedSource === "ChatGPT") return { source: "ChatGPT Ads", medium };
  }
  // Older releases classified Google utilities (for example Tag Assistant) as Google organic.
  // Correct those rows from the referrer host already stored with the session.
  if (normalizedSource === "Google" && medium === "organic" && inferred.source === "Google tools") {
    return { source: inferred.source, medium: inferred.medium };
  }
  if (normalizedSource === DIRECT_SOURCE && referrerHost && inferred.source !== DIRECT_SOURCE) return inferred;
  return { source: normalizedSource, medium: medium || (normalizedSource === DIRECT_SOURCE ? "direct" : "—") };
}

function pagePath(value: unknown) {
  if (typeof value !== "string" || value.length > 512 || !value.startsWith("/") || value.startsWith("//")) return "/";
  return value.split(/[?#]/, 1)[0].replace(/[\u0000-\u001f]/g, "") || "/";
}

function classifyReferrer(host: string | null) {
  if (!host) return { source: DIRECT_SOURCE, medium: "direct" as string | null };
  const normalized = host.replace(/^www\./, "");
  if (normalized === "com.google.android.googlequicksearchbox" || /^google\.[a-z]{2,3}(\.[a-z]{2})?$/i.test(normalized)) return { source: "Google", medium: "organic" };
  if (/(^|\.)google\./i.test(normalized)) return { source: "Google tools", medium: "referral" };
  if (/(^|\.)bing\.com$/i.test(normalized)) return { source: "Bing", medium: "organic" };
  if (/(^|\.)yahoo\./i.test(normalized)) return { source: "Yahoo", medium: "organic" };
  if (/(^|\.)duckduckgo\.com$/i.test(normalized)) return { source: "DuckDuckGo", medium: "organic" };
  if (/(^|\.)(chatgpt\.com|chat\.openai\.com)$/i.test(normalized)) return { source: "ChatGPT", medium: "referral" };
  const socialSources: Array<[RegExp, string]> = [
    [/(^|\.)facebook\.com$/i, "Facebook"], [/(^|\.)instagram\.com$/i, "Instagram"],
    [/(^|\.)tiktok\.com$/i, "TikTok"], [/(^|\.)youtube\.com$/i, "YouTube"],
    [/(^|\.)youtu\.be$/i, "YouTube"], [/(^|\.)zalo\.me$/i, "Zalo"],
  ];
  const social = socialSources.find(([pattern]) => pattern.test(normalized));
  return social ? { source: social[1], medium: "social" } : { source: normalized.slice(0, 120), medium: "referral" };
}

function parseWindow(fromValue?: string, toValue?: string) {
  const to = toValue ? new Date(toValue) : new Date();
  const from = fromValue ? new Date(fromValue) : new Date(to.getTime() - 29 * 86400000);
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || to <= from || to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86400000) {
    throw new BadRequestException("Khoảng thống kê phải hợp lệ và không vượt quá 366 ngày.");
  }
  return { from, to };
}

@Injectable()
export class MarketingService {
  constructor(private readonly prisma: PrismaService) {}

  async recordPageView(body: Record<string, unknown>) {
    const id = typeof body.sessionId === "string" ? body.sessionId.trim() : "";
    const visitorId = typeof body.visitorId === "string" ? body.visitorId.trim() : "";
    if (!UUID.test(id) || !UUID.test(visitorId)) throw new BadRequestException("Phiên thống kê không hợp lệ.");
    const visitorHash = createHash("sha256").update(visitorId).digest("hex");
    const path = pagePath(body.path);
    let referrerHost: string | null = null;
    if (typeof body.referrer === "string" && body.referrer.length <= 512) {
      try { referrerHost = new URL(body.referrer).hostname.toLowerCase().slice(0, 180) || null; } catch { /* Ignore invalid referrer values. */ }
    }
    const existing = await this.prisma.marketingSession.findUnique({ where: { id }, select: { visitorHash: true, source: true, medium: true, campaign: true, referrerHost: true, openaiAdsConsentAt: true } });
    if (existing && existing.visitorHash !== visitorHash) throw new BadRequestException("Phiên thống kê không khớp.");
    const explicitSource = sourceLabel(body.source);
    const inferred = classifyReferrer(referrerHost);
    const source = explicitSource || inferred.source;
    // An explicit UTM source without a medium is incomplete; don't infer organic/direct from a referrer.
    const medium = label(body.medium, 120) || (explicitSource ? null : inferred.medium);
    const campaign = label(body.campaign, 160);
    const shouldImproveSource = Boolean(existing && isKnownSource(source) && !isKnownSource(existing.source));
    const now = new Date();
    const touchOnly = body.touchOnly === true;
    const consent = body.chatgptAdsConsent === "granted" || body.chatgptAdsConsent === "denied" ? body.chatgptAdsConsent : null;
    const oppref = consent === "granted" && typeof body.oppref === "string" && body.oppref.length <= 512 && !/[\u0000-\u001f\u007f]/u.test(body.oppref) ? body.oppref : null;
    await this.prisma.marketingSession.upsert({
      where: { id },
      create: { id, visitorHash, source, medium, campaign, referrerHost, landingPath: path, lastPath: path, pageViews: 1, startedAt: now, lastSeenAt: now },
      update: {
        lastPath: path,
        lastSeenAt: now,
        ...(!touchOnly ? { pageViews: { increment: 1 } } : {}),
        ...(shouldImproveSource ? { source, medium, campaign: campaign || existing?.campaign, referrerHost: referrerHost || existing?.referrerHost } : {}),
        ...(!existing?.referrerHost && referrerHost ? { referrerHost } : {}),
      },
    });
    if (consent) await this.recordAdsConsent(visitorHash, consent === "granted", body.adsDecisionAt, id, oppref);
    return { accepted: true };
  }

  // Serialize decisions per visitor. A delayed page view cannot undo a newer withdrawal.
  private async recordAdsConsent(visitorHash: string, granted: boolean, timestamp: unknown, sessionId?: string, oppref?: string | null) {
    const now = Date.now();
    const value = typeof timestamp === "number" && Number.isSafeInteger(timestamp) && timestamp > 0 && timestamp <= now + 60_000
      ? Math.min(timestamp, now) : granted ? 0 : now;
    const decisionAt = new Date(value);
    await this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${visitorHash}))`;
      const previous = await tx.marketingAdsConsent.findUnique({ where: { visitorHash } });
      if (previous && (previous.decisionAt > decisionAt || (+previous.decisionAt === +decisionAt && !previous.granted && granted))) return;
      await tx.marketingAdsConsent.upsert({ where: { visitorHash }, create: { visitorHash, granted, decisionAt }, update: { granted, decisionAt } });
      if (!granted) {
        await tx.marketingSession.updateMany({ where: { visitorHash }, data: { openaiAdsConsentAt: null, openaiOppref: null } });
      } else if (sessionId) {
        const session = await tx.marketingSession.findUnique({ where: { id: sessionId }, select: { openaiAdsConsentAt: true } });
        await tx.marketingSession.updateMany({ where: { id: sessionId, visitorHash }, data: {
          openaiAdsConsentAt: session?.openaiAdsConsentAt || (value ? decisionAt : new Date(now)), ...(oppref ? { openaiOppref: oppref } : {}),
        } });
      }
    });
  }

  async revokeAdsConsent(body: Record<string, unknown>) {
    if (typeof body.visitorId !== "string" || !UUID.test(body.visitorId)) throw new BadRequestException("Mã khách truy cập không hợp lệ.");
    const visitorHash = createHash("sha256").update(body.visitorId).digest("hex");
    await this.recordAdsConsent(visitorHash, false, body.decisionAt);
    return { accepted: true };
  }

  async recordSignup(sessionIdValue: unknown) {
    const sessionId = typeof sessionIdValue === "string" ? sessionIdValue.trim() : "";
    if (!UUID.test(sessionId)) return { accepted: false };
    await this.prisma.marketingSession.updateMany({
      where: { id: sessionId, signedUpAt: null },
      data: { signedUpAt: new Date() },
    });
    return { accepted: true };
  }

  async recordCartAdd(sessionIdValue: unknown) {
    const sessionId = typeof sessionIdValue === "string" ? sessionIdValue.trim() : "";
    if (!UUID.test(sessionId)) return { accepted: false };
    const now = new Date();
    await this.prisma.marketingSession.updateMany({ where: { id: sessionId }, data: { cartAddCount: { increment: 1 }, cartAddedAt: now, lastSeenAt: now } });
    return { accepted: true };
  }

  async overview(fromValue?: string, toValue?: string, includeCohorts = true) {
    const { from, to } = parseWindow(fromValue, toValue);
    const sessionWhere = { startedAt: { gte: from, lt: to } };
    const signupWhere = { signedUpAt: { gte: from, lt: to } };
    const spendWhere = { spentOn: { gte: from, lt: to } };
    const settledBefore = new Date(Date.now() - 30 * 60 * 1000);
    const firstCostDay = new Date(vietnamDay(from) + "T00:00:00Z");
    const lastCostDay = new Date(vietnamDay(new Date(to.getTime() - 1)) + "T00:00:00Z");
    const costWhere = { gte: firstCostDay, lte: lastCostDay };
    const [sessionCount, sessionAggregate, distinctVisitors, visitorSegments, settledSessions, bouncedSessions, cartSessions, sessionGroups, signupGroups, manualSpends, adDays, spends, paidOrders, cohorts] = await Promise.all([
      this.prisma.marketingSession.count({ where: sessionWhere }),
      this.prisma.marketingSession.aggregate({ where: sessionWhere, _sum: { pageViews: true } }),
      this.prisma.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(DISTINCT visitor_hash) AS count FROM marketing_sessions WHERE started_at >= ${from} AND started_at < ${to}`,
      this.prisma.$queryRaw<Array<{ firstTime: bigint; returning: bigint }>>`
        WITH period_visitors AS (
          SELECT DISTINCT visitor_hash FROM marketing_sessions
          WHERE started_at >= ${from} AND started_at < ${to}
        ), first_seen AS (
          SELECT visitor_hash, MIN(started_at) AS first_seen_at
          FROM marketing_sessions GROUP BY visitor_hash
        )
        SELECT COUNT(*) FILTER (WHERE first_seen.first_seen_at >= ${from} AND first_seen.first_seen_at < ${to})::bigint AS "firstTime",
               COUNT(*) FILTER (WHERE first_seen.first_seen_at < ${from})::bigint AS returning
        FROM period_visitors JOIN first_seen USING (visitor_hash)
      `,
      this.prisma.marketingSession.count({ where: { ...sessionWhere, lastSeenAt: { lt: settledBefore } } }),
      this.prisma.marketingSession.count({ where: { ...sessionWhere, lastSeenAt: { lt: settledBefore }, pageViews: 1 } }),
      this.prisma.marketingSession.count({ where: { cartAddedAt: { gte: from, lt: to } } }),
      this.prisma.marketingSession.groupBy({ by: ["source", "medium", "campaign", "referrerHost"], where: sessionWhere, _count: { _all: true }, _sum: { pageViews: true } }),
      this.prisma.marketingSession.groupBy({ by: ["source", "medium", "campaign", "referrerHost"], where: signupWhere, _count: { _all: true } }),
      this.prisma.marketingSpend.findMany({ where: { spentOn: costWhere }, select: { spentOn: true, source: true, campaign: true, amount: true } }),
      this.prisma.adsSpendDay.findMany({ where: { day: costWhere } }),
      this.prisma.marketingSpend.findMany({ where: { spentOn: costWhere }, orderBy: [{ spentOn: "desc" }, { createdAt: "desc" }], take: 100 }),
      this.prisma.order.findMany({
        where: { marketingSessionId: { not: null }, status: { not: "CANCELLED" }, payments: { some: { status: { in: [...PAID_PAYMENT_STATES] }, paidAt: { gte: from, lt: to } } } },
        select: { id: true, marketingSessionId: true, totalAmount: true, marketingSession: { select: { source: true, medium: true, campaign: true, referrerHost: true, visitorHash: true, cartAddedAt: true } }, payments: { where: { status: { in: [...PAID_PAYMENT_STATES] }, paidAt: { not: null } }, orderBy: { paidAt: "asc" }, select: { amount: true, paidAt: true, refunds: { select: { amount: true } } } } },
      }),
      includeCohorts ? this.cohortRetention() : Promise.resolve([]),
    ]);
    const spendGroups = mergeAdsSpend(adDays, manualSpends);
    const totalSpend = spendGroups.reduce((sum, row) => sum + row.amount, 0);
    const knownSources = new Set(spendGroups.map(row => row.source));
    for (const day of adDays) if (day.fetchedAt && !day.error && day.currency === "VND" && day.amount != null) knownSources.add(spendSources[day.platform as keyof typeof spendSources]);
    const expectedCostDays = Math.round((lastCostDay.getTime() - firstCostDay.getTime()) / 86400000) + 1;
    const spendCoverage = spendPlatforms.map(platform => {
      const records = adDays.filter(day => day.platform === platform);
      const valid = records.filter(day => day.fetchedAt && !day.error && day.currency === "VND" && day.amount != null);
      return { platform, source: spendSources[platform], days: valid.length, expectedDays: expectedCostDays,
        errors: records.filter(day => day.error).length,
        currencyOrSpendErrors: records.filter(day => day.error === "currency_or_spend_unavailable").length,
        lastFetchedAt: valid.map(day => day.fetchedAt!.toISOString()).sort().at(-1) || null };
    });
    const incompleteSources = new Set(spendCoverage
      .filter(p => (p.days > 0 || p.errors > 0) && p.days < p.expectedDays)
      .map(p => p.source));
    const spendComplete = (source: string) => knownSources.has(source) && !incompleteSources.has(source);
    const metricDays = adDays.filter(day => day.fetchedAt && !day.error && day.impressions != null && day.clicks != null);
    const adMetricsComplete = spendPlatforms.every(platform =>
      metricDays.filter(day => day.platform === platform).length === expectedCostDays);
    const adImpressions = metricDays.reduce((sum, day) => sum + Number(day.impressions), 0);
    const adClicks = metricDays.reduce((sum, day) => sum + Number(day.clicks), 0);
    const fullyPaidOrders = paidOrders.filter((order) => {
      let captured = 0;
      let settledAt: Date | null = null;
      for (const payment of order.payments) {
        captured += Number(payment.amount);
        if (!settledAt && captured >= Number(order.totalAmount)) settledAt = payment.paidAt;
      }
      return settledAt != null && settledAt >= from && settledAt < to;
    });

    const byKey = new Map<string, { source: string; medium: string; campaign: string; sessions: number; pageViews: number; signups: number; paidOrders: number; paidRevenue: number; spend: number }>();
    const getGroup = (source: string | null, medium: string | null, campaign: string | null, referrerHost: string | null = null) => {
      const attribution = resolveAttribution(source, medium, referrerHost);
      const key = `${attribution.source}\u0000${attribution.medium || ""}\u0000${campaign || ""}`;
      let item = byKey.get(key);
      if (!item) {
        item = { source: attribution.source, medium: attribution.medium || "—", campaign: campaign || "—", sessions: 0, pageViews: 0, signups: 0, paidOrders: 0, paidRevenue: 0, spend: 0 };
        byKey.set(key, item);
      }
      return item;
    };
    for (const group of sessionGroups) {
      const item = getGroup(group.source, group.medium, group.campaign, group.referrerHost);
      item.sessions += group._count._all;
      item.pageViews += group._sum.pageViews || 0;
    }
    for (const group of signupGroups) getGroup(group.source, group.medium, group.campaign, group.referrerHost).signups += group._count._all;
    for (const order of fullyPaidOrders) {
      const session = order.marketingSession;
      if (!session) continue;
      const item = getGroup(session.source, session.medium, session.campaign, session.referrerHost);
      item.paidOrders += 1;
      item.paidRevenue += order.payments.reduce((sum, payment) => sum + Math.max(0, Number(payment.amount) - payment.refunds.reduce((refundSum, refund) => refundSum + Number(refund.amount), 0)), 0);
    }
    const channelsMap = new Map<string, { source: string; mediums: Set<string>; campaign: string; sessions: number; pageViews: number; signups: number; paidOrders: number; paidRevenue: number; spend: number }>();
    for (const row of byKey.values()) {
      const channel = row.source;
      let item = channelsMap.get(channel);
      if (!item) {
        item = { source: channel, mediums: new Set(), campaign: "—", sessions: 0, pageViews: 0, signups: 0, paidOrders: 0, paidRevenue: 0, spend: 0 };
        channelsMap.set(channel, item);
      }
      if (row.medium && row.medium !== "—") item.mediums.add(row.medium);
      item.sessions += row.sessions;
      item.pageViews += row.pageViews;
      item.signups += row.signups;
      item.paidOrders += row.paidOrders;
      item.paidRevenue += row.paidRevenue;
    }
    const campaignsMap = new Map<string, { source: string; medium: string; campaign: string; sessions: number; pageViews: number; signups: number; paidOrders: number; paidRevenue: number; spend: number }>();
    for (const row of byKey.values()) {
      if (row.campaign === "—") continue;
      const key = `${row.source}\u0000${row.campaign}`;
      let item = campaignsMap.get(key);
      if (!item) {
        item = { source: row.source, medium: "—", campaign: row.campaign, sessions: 0, pageViews: 0, signups: 0, paidOrders: 0, paidRevenue: 0, spend: 0 };
        campaignsMap.set(key, item);
      }
      item.sessions += row.sessions;
      item.pageViews += row.pageViews;
      item.signups += row.signups;
      item.paidOrders += row.paidOrders;
      item.paidRevenue += row.paidRevenue;
    }
    for (const group of spendGroups) {
      const source = reportSource(group.source);
      const amount = group.amount;
      const channel = channelsMap.get(source) || { source, mediums: new Set<string>(), campaign: "—", sessions: 0, pageViews: 0, signups: 0, paidOrders: 0, paidRevenue: 0, spend: 0 };
      channel.spend += amount;
      channelsMap.set(source, channel);
      const matched = [...campaignsMap.values()].find(row => row.source === source && (row.campaign === group.campaign || row.campaign === group.campaignId));
      const campaignName = matched?.campaign || group.campaign;
      const key = `${source}\u0000${campaignName}`;
      const campaign = campaignsMap.get(key) || { source, medium: "—", campaign: campaignName, sessions: 0, pageViews: 0, signups: 0, paidOrders: 0, paidRevenue: 0, spend: 0 };
      campaign.spend += amount;
      campaignsMap.set(key, campaign);
    }
    const channels = [...channelsMap.values()].sort((a, b) => b.sessions - a.sessions).map(({ mediums, ...row }) => ({ ...row, spendKnown: knownSources.has(row.source), spendComplete: spendComplete(row.source), ...marketingRatios({ ...row, spendComplete: spendComplete(row.source) }), medium: mediums.size ? [...mediums].sort().join(", ") : row.source === DIRECT_SOURCE ? "direct" : "—", conversionRate: row.sessions ? row.paidOrders / row.sessions : 0 }));
    const campaigns = [...campaignsMap.values()].sort((a, b) => b.spend - a.spend || b.paidOrders - a.paidOrders || b.sessions - a.sessions).slice(0, 20).map((row) => {
      const spendKnown = spendGroups.some(cost => cost.source === row.source && (cost.campaign === row.campaign || cost.campaignId === row.campaign));
      return { ...row, spendKnown, spendComplete: spendKnown && spendComplete(row.source), ...marketingRatios({ ...row, spendComplete: spendKnown && spendComplete(row.source) }), conversionRate: row.sessions ? row.paidOrders / row.sessions : 0 };
    });
    const signups = [...byKey.values()].reduce((sum, row) => sum + row.signups, 0);
    const paidOrderCount = fullyPaidOrders.length;
    const paidVisitorCount = new Set(fullyPaidOrders.map((order) => order.marketingSession?.visitorHash).filter((value): value is string => Boolean(value))).size;
    const cartConvertedSessions = new Set(fullyPaidOrders
      .filter((order) => order.marketingSession?.cartAddedAt && order.marketingSession.cartAddedAt >= from && order.marketingSession.cartAddedAt < to)
      .map((order) => order.marketingSessionId)
      .filter((value): value is string => Boolean(value))).size;
    return {
      from: from.toISOString(), to: to.toISOString(),
      totals: {
        sessions: sessionCount,
        visitors: Number(distinctVisitors[0]?.count || 0),
        visitorSegments: { firstTime: Number(visitorSegments[0]?.firstTime || 0), returning: Number(visitorSegments[0]?.returning || 0) },
        settledSessions,
        bouncedSessions,
        bounceRate: settledSessions ? bouncedSessions / settledSessions : null,
        cartSessions,
        cartConvertedSessions,
        cartAbandonmentRate: cartSessions ? Math.max(0, cartSessions - cartConvertedSessions) / cartSessions : null,
        pageViews: sessionAggregate._sum.pageViews || 0,
        signups,
        paidOrders: paidOrderCount,
        spend: totalSpend,
        spendKnown: knownSources.size > 0,
        adImpressions, adClicks, adCtr: clickThroughRate(adMetricsComplete ? adClicks : null, adMetricsComplete ? adImpressions : null),
        cpa: (() => {
          const attributedOrders = [...channelsMap.values()].filter(row => knownSources.has(row.source)).reduce((sum, row) => sum + row.paidOrders, 0);
          return attributedOrders && !incompleteSources.size ? Math.round(totalSpend / attributedOrders) : null;
        })(),
        paidVisitors: paidVisitorCount,
        visitorToPaid: Number(distinctVisitors[0]?.count || 0) ? paidVisitorCount / Number(distinctVisitors[0]?.count || 0) : 0,
        paidRevenue: fullyPaidOrders.reduce((sum, order) => sum + order.payments.reduce((paymentSum, payment) => paymentSum + Math.max(0, Number(payment.amount) - payment.refunds.reduce((refundSum, refund) => refundSum + Number(refund.amount), 0)), 0), 0),
      },
      funnel: [
        { key: "sessions", label: "Phiên truy cập", count: sessionCount },
        { key: "signup", label: "Đăng ký đã xác minh", count: signups },
        { key: "paid", label: "Đơn đã thanh toán", count: paidOrderCount },
      ],
      channels,
      campaigns,
      spendCoverage,
      dataWarnings: [
        ...(spendCoverage.some(p => p.days < p.expectedDays) ? ["Chi phí tự động chưa đủ mọi ngày trong kỳ. CPA và ROAS có thể chưa đầy đủ."] : []),
        ...(spendCoverage.some(p => p.currencyOrSpendErrors) ? ["Có ngày chưa nhận được chi phí VND hợp lệ. Kiểm tra tiền tệ tài khoản quảng cáo."] : []),
        ...(channelsMap.has(DIRECT_SOURCE) ? ["Một số phiên chưa nhận diện được nguồn. Doanh thu theo kênh có thể thiếu."] : []),
      ],
      cohorts,
      spends: spends.map((row) => ({ ...row, amount: Number(row.amount), spentOn: row.spentOn.toISOString().slice(0, 10) })),
    };
  }

  private async cohortRetention() {
    const rows = await this.prisma.$queryRaw<Array<{ cohort: string; month_index: number; cohort_size: bigint; active_visitors: bigint }>>`
      WITH signup_visitors AS (
        SELECT visitor_hash, MIN(signed_up_at) AS signed_up_at
        FROM marketing_sessions
        WHERE signed_up_at IS NOT NULL
        GROUP BY visitor_hash
      ), cohort_visitors AS (
        SELECT visitor_hash, date_trunc('month', signed_up_at AT TIME ZONE 'Asia/Ho_Chi_Minh') AS cohort_month
        FROM signup_visitors
        WHERE signed_up_at >= (date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh') - INTERVAL '6 months') AT TIME ZONE 'Asia/Ho_Chi_Minh'
          AND signed_up_at < (date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh') + INTERVAL '1 month') AT TIME ZONE 'Asia/Ho_Chi_Minh'
      ), visitor_activity AS (
        SELECT DISTINCT cv.visitor_hash, cv.cohort_month,
          (
            (EXTRACT(YEAR FROM date_trunc('month', ms.last_seen_at AT TIME ZONE 'Asia/Ho_Chi_Minh')) - EXTRACT(YEAR FROM cv.cohort_month)) * 12
            + EXTRACT(MONTH FROM date_trunc('month', ms.last_seen_at AT TIME ZONE 'Asia/Ho_Chi_Minh')) - EXTRACT(MONTH FROM cv.cohort_month)
          )::int AS month_index
        FROM cohort_visitors cv
        JOIN marketing_sessions ms ON ms.visitor_hash = cv.visitor_hash
        WHERE ms.last_seen_at >= (cv.cohort_month AT TIME ZONE 'Asia/Ho_Chi_Minh')
          AND ms.last_seen_at < ((cv.cohort_month + INTERVAL '7 months') AT TIME ZONE 'Asia/Ho_Chi_Minh')
      ), cohort_sizes AS (
        SELECT cohort_month, COUNT(*)::bigint AS cohort_size
        FROM cohort_visitors
        GROUP BY cohort_month
      )
      SELECT to_char(cs.cohort_month, 'YYYY-MM') AS cohort,
        month_grid.month_index,
        cs.cohort_size,
        COUNT(DISTINCT va.visitor_hash)::bigint AS active_visitors
      FROM cohort_sizes cs
      CROSS JOIN LATERAL generate_series(
        0,
        LEAST(6, (
          (EXTRACT(YEAR FROM date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')) - EXTRACT(YEAR FROM cs.cohort_month)) * 12
          + EXTRACT(MONTH FROM date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')) - EXTRACT(MONTH FROM cs.cohort_month)
        )::int)
      ) AS month_grid(month_index)
      LEFT JOIN visitor_activity va ON va.cohort_month = cs.cohort_month AND va.month_index = month_grid.month_index
      GROUP BY cs.cohort_month, cs.cohort_size, month_grid.month_index
      ORDER BY cs.cohort_month ASC, month_grid.month_index ASC`;
    const cohorts = new Map<string, { cohort: string; size: number; months: Array<number | null> }>();
    for (const row of rows) {
      let cohort = cohorts.get(row.cohort);
      if (!cohort) {
        cohort = { cohort: row.cohort, size: Number(row.cohort_size), months: Array(7).fill(null) };
        cohorts.set(row.cohort, cohort);
      }
      if (row.month_index >= 0 && row.month_index < 7 && cohort.size > 0) cohort.months[row.month_index] = Number(row.active_visitors) / cohort.size;
    }
    return [...cohorts.values()];
  }

  async createSpend(actor: AdminIdentity, body: Record<string, unknown>) {
    const date = typeof body.spentOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.spentOn) ? new Date(`${body.spentOn}T00:00:00.000Z`) : null;
    const source = sourceLabel(body.source);
    const campaign = label(body.campaign, 160);
    const amount = Number(body.amount);
    const note = label(body.note, 500);
    if (!date || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== body.spentOn) throw new BadRequestException("Ngày chi phí chưa hợp lệ.");
    if (!source || !campaign) throw new BadRequestException("Cần nhập kênh và tên chiến dịch.");
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 1_000_000_000_000) throw new BadRequestException("Chi phí phải là số nguyên dương hợp lệ.");
    if (Object.keys(body).some((key) => !["spentOn", "source", "campaign", "amount", "note"].includes(key))) throw new BadRequestException("Dữ liệu chi phí chứa trường không được hỗ trợ.");
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.marketingSpend.create({ data: { id: randomUUID(), spentOn: date, source, campaign, amount, note: note || null, createdByAdminId: actor.id } });
      await tx.auditLog.create({ data: { adminId: actor.id, correlationId: actor.correlationId, action: "MARKETING_SPEND_CREATED", entityType: "MARKETING_SPEND", entityId: row.id, after: { ...row, amount: Number(row.amount) } as any } });
      return { ...row, amount: Number(row.amount), spentOn: row.spentOn.toISOString().slice(0, 10) };
    });
  }
}
