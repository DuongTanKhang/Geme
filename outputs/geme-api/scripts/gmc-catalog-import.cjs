// One-off operator import. Run inside the API container with GMC_IMPORT_APPLY=1
// and GMC_IMPORT_LIMIT set explicitly. Default execution only reports a plan.
// Only inserts verified new offers. Never updates or deletes existing offers.
const { PrismaService } = require('./dist/prisma/prisma.service.js');
const { CatalogReadService } = require('./dist/commerce/catalog-read.service.js');
const { CatalogAuditService, matchGmcOffers } = require('./dist/ads-reporting/catalog-audit.service.js');
const { GmcCatalogSyncService } = require('./dist/ads-reporting/gmc-catalog-sync.service.js');
const { MerchantApiService } = require('./dist/ads-reporting/merchant-api.service.js');

async function main() {
  const prisma = new PrismaService();
  try {
    const merchant = new MerchantApiService();
    const sourceId = process.env.GMC_CATALOG_DATA_SOURCE_ID;
    const merchantId = merchant.status().merchantId;
    if (!/^\d+$/.test(sourceId || '') || !/^\d+$/.test(merchantId || '')) throw Error('Missing source configuration');
    const source = 'accounts/' + merchantId + '/dataSources/' + sourceId;
    const info = await merchant.catalogSource(source);
    const primary = info.primaryProductDataSource;
    if (info.input !== 'API' || !primary || primary.contentLanguage !== 'vi' || primary.feedLabel !== 'VN' ||
      !Array.isArray(primary.countries) || !primary.countries.includes('VN')) throw Error('Unexpected destination configuration');
    const audit = new CatalogAuditService(prisma, new CatalogReadService(prisma), null, null, merchant);
    const plan = await new GmcCatalogSyncService(audit, merchant).plan();
    if (!plan.insertSourceConfigured) throw Error('Source not verified');
    const prior = await prisma.auditLog.findMany({ where: { entityType: 'GMC_CATALOG_IMPORT', action: 'GMC_IMPORT_SUBMITTED' }, select: { entityId: true } });
    const submitted = new Set(prior.map(x => x.entityId));
    const candidates = plan.eligible.filter(x => x.action === 'insert' && x.source === source && !submitted.has(x.id));
    if (process.env.GMC_IMPORT_APPLY !== '1') {
      console.log(JSON.stringify({ mode: 'preview', candidates: candidates.length, source })); return;
    }
    const limit = Number(process.env.GMC_IMPORT_LIMIT);
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw Error('Explicit limit 1–1000 required');
    const token = await merchant.accessToken();
    let accepted = 0, rejected = 0, stopped = false;
    const failures = [];
    for (const item of candidates.slice(0, limit)) {
      await prisma.auditLog.create({ data: { action: 'GMC_IMPORT_SUBMITTED', entityType: 'GMC_CATALOG_IMPORT',
        entityId: item.id, after: { source, operation: 'insert', initiatedBy: 'authorized-ssh-operator' } } });
      let response;
      try {
        response = await fetch('https://merchantapi.googleapis.com/products/v1/accounts/' + merchantId +
          '/productInputs:insert?dataSource=' + encodeURIComponent(source), {
          method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
          body: JSON.stringify({ offerId: item.id, contentLanguage: 'vi', feedLabel: 'VN',
            productAttributes: { title: item.title, description: item.description, imageLink: item.imageLink,
              link: item.link, brand: 'GEME', condition: 'NEW', availability: item.inStock ? 'IN_STOCK' : 'OUT_OF_STOCK',
              price: { amountMicros: (BigInt(item.price) * 1000000n).toString(), currencyCode: 'VND' } } }),
          signal: AbortSignal.timeout(25000),
        });
      } catch {
        failures.push({ id: item.id, reason: 'Network result unknown; review before retry' }); stopped = true; break;
      }
      const body = await response.json().catch(() => ({}));
      if (response.ok) {
        accepted++;
        await prisma.auditLog.create({ data: { action: 'GMC_IMPORT_ACCEPTED', entityType: 'GMC_CATALOG_IMPORT',
          entityId: item.id, after: { source } } });
      } else {
        rejected++;
        failures.push({ id: item.id, status: response.status, reason: String(body.error?.message || 'Google rejected request').slice(0, 400) });
        if ([401, 403, 429].includes(response.status) || response.status >= 500 || rejected >= 5) { stopped = true; break; }
      }
    }
    console.log(JSON.stringify({ mode: 'apply', candidates: candidates.length, accepted, rejected, stopped, failures }));
    if (stopped) process.exitCode = 2;
  } finally { await prisma.$disconnect(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
