import test from 'node:test';
import assert from 'node:assert/strict';
import { GOOGLE_VIEWS, googleBidding, googleConversionStatus, googleCreate, googleCreateAsset, googleCreateConversion, googleCsvCell, googleDeclaration, googleEditSearchAd, googleLinkAsset, googleMutation, googlePmaxRetailCampaign, googleQuery, googleRange, googleRemoveAsset, googleRemoveTarget, googleShoppingCampaign, googleValue, validGoogleRange } from '../app/google-ads-manager-utils.ts';
import { googleShoppingIssues, googleShoppingStatus } from '../app/google-ads-manager-utils.ts';
import { googleCampaignNegative, googleConversionSettings, googleCampaignLocation } from '../app/google-ads-manager-utils.ts';
import { GOOGLE_PRODUCT_DIMENSIONS, googleProductInsightQuery } from '../app/google-product-insights.ts';

const range = { since: '2026-11-01', until: '2026-11-30' };
const customer = '6122849388';

test('product insights use supported dimensions and reject untrusted query fragments', () => {
  for (const dimension of GOOGLE_PRODUCT_DIMENSIONS) {
    const query = googleProductInsightQuery(dimension.field, range);
    assert.match(query, /FROM shopping_performance_view/);
    assert.ok(query.includes('segments.' + dimension.field));
  }
  assert.throws(() => googleProductInsightQuery("product_brand FROM customer", range));
  assert.throws(() => googleProductInsightQuery("product_brand", { since: "2026-11-30", until: "2026-11-01" }));
});

test('new campaign location is explicit and restricted to the selected account', () => {
  const campaign = `customers/${customer}/campaigns/-2`;
  assert.equal(googleCampaignLocation(customer, campaign, 'geoTargetConstants/2704').campaignCriterionOperation.create.location.geoTargetConstant, 'geoTargetConstants/2704');
  assert.throws(() => googleCampaignLocation(customer, 'customers/1234567890/campaigns/-2', 'geoTargetConstants/2704'));
  assert.throws(() => googleCampaignLocation(customer, campaign, 'Vietnam'));
});

test('campaign negatives and conversion roles validate input', () => {
  const campaign = `customers/${customer}/campaigns/123`;
  const op = googleCampaignNegative(customer, campaign, '  bạc giả  ', 'PHRASE').campaignCriterionOperation.create;
  assert.deepEqual(op, { campaign, negative: true, keyword: { text: 'bạc giả', matchType: 'PHRASE' } });
  assert.match(googleQuery('campaignNegatives', range), /campaign_criterion\.negative = true/);
  assert.throws(() => googleCampaignNegative('1111111111', campaign, 'bạc', 'EXACT'));
  assert.throws(() => googleCampaignNegative(customer, campaign, 'a '.repeat(11), 'EXACT'));
  assert.throws(() => googleCampaignNegative(customer, campaign, 'bạc', 'INVALID'));
  const resource = `customers/${customer}/conversionActions/42`;
  assert.deepEqual(googleConversionSettings(resource, 'false').conversionActionOperation, { update: { resourceName: resource, primaryForGoal: false }, updateMask: 'primaryForGoal' });
  assert.throws(() => googleConversionSettings(resource, 'invalid'));
});

test('Shopping explains eligibility and requests Google issue details', () => {
  assert.match(googleQuery('products', range), /shopping_product\.issues/);
  assert.equal(googleShoppingStatus('NOT_ELIGIBLE'), 'Chưa thể chạy quảng cáo');
  const [issue] = googleShoppingIssues({shoppingProduct:{issues:[{errorCode:'not_eligible_in_any_campaign',documentation:'https://support.google.com/google-ads/answer/12097493'}]}});
  assert.match(issue.summary, /Chưa có chiến dịch/);
  assert.equal(googleShoppingIssues({shoppingProduct:{issues:[{documentation:'javascript:alert(1)'}]}})[0].documentation, '');
  assert.deepEqual(googleShoppingIssues({}), []);
});
test('queries cover all views and use compatible keyword reporting resource', () => {
  for (const section of Object.keys(GOOGLE_VIEWS)) assert.match(googleQuery(section, range), /^SELECT .+ FROM /);
  assert.match(googleQuery('keywords', range, true), /FROM keyword_view/);
  assert.match(googleQuery('searchTerms', range), /segments.date BETWEEN '2026-11-01' AND '2026-11-30'/);
  assert.doesNotMatch(googleQuery('campaigns', range), /metrics\./);
});
test('Google JSON fields and date ranges', () => {
  assert.equal(googleValue({ adGroupAd: { policySummary: { approvalStatus: 'APPROVED' } } }, 'ad_group_ad.policy_summary.approval_status'), 'APPROVED');
  assert.equal(validGoogleRange(range), true);
  assert.equal(validGoogleRange({ since: '2026-02-30', until: '2026-03-01' }), false);
  assert.equal(validGoogleRange({ since: '2026-12-01', until: '2026-11-01' }), false);
  assert.match(googleRange().until, /^\d{4}-\d{2}-\d{2}$/);
});
test('mutations use explicit masks and reject invalid data', () => {
  assert.equal(googleMutation('campaigns', `customers/${customer}/campaigns/12`, 'PAUSED').campaignOperation.updateMask, 'status');
  assert.equal(googleMutation('budgets', `customers/${customer}/campaignBudgets/12`, 12000).campaignBudgetOperation.update.amountMicros, '12000000000');
  assert.throws(() => googleMutation('campaigns', `customers/${customer}/campaigns/12`, 'REMOVED'));
  assert.throws(() => googleMutation('budgets', `customers/${customer}/campaignBudgets/12`, -1));
  assert.throws(() => googleMutation('campaigns', 'customers/1/campaigns/12', 'PAUSED'));
});
test('guided creation stays paused and validates parents and creative', () => {
  assert.equal(googleCreate('adGroups', { parent: `customers/${customer}/campaigns/123`, name: 'Nhóm' }, customer).adGroupOperation.create.status, 'PAUSED');
  assert.throws(() => googleCreate('keywords', { parent: 'customers/1111111111/adGroups/3', name: 'bạc', match: 'PHRASE' }, customer));
  assert.throws(() => googleCreate('ads', { parent: `customers/${customer}/adGroups/3`, url: 'http://example.com', headlines: 'a\nb\nc', descriptions: 'a\nb' }, customer));
  const ad = googleCreate('ads', { parent: `customers/${customer}/adGroups/3`, url: 'https://geme.vn', headlines: 'a\nb\nc', descriptions: 'a\nb' }, customer);
  assert.equal(ad.adGroupAdOperation.create.status, 'PAUSED');
});
test('CSV escapes spreadsheet formulas and quotes', () => {
  assert.equal(googleCsvCell('=1+1'), '"\'=1+1"');
  assert.equal(googleCsvCell('a"b'), '"a""b"');
});
test('targeting requires a matching account and valid Google constants', () => {
  const parent = `customers/${customer}/campaigns/123`;
  const location = googleCreate('locationTargets', { parent, target: 'geoTargetConstants/2704', negative: 'true' }, customer);
  assert.equal(location.campaignCriterionOperation.create.negative, true);
  assert.equal(googleCreate('languages', { parent, target: 'languageConstants/1040' }, customer).campaignCriterionOperation.create.language.languageConstant, 'languageConstants/1040');
  assert.throws(() => googleCreate('languages', { parent, target: 'geoTargetConstants/2704' }, customer));
  assert.throws(() => googleCreate('locationTargets', { parent: 'customers/1111111111/campaigns/123', target: 'geoTargetConstants/2704' }, customer));
  assert.equal(googleRemoveTarget(`customers/${customer}/campaignCriteria/123~456`).campaignCriterionOperation.remove, `customers/${customer}/campaignCriteria/123~456`);
  assert.throws(() => googleRemoveTarget(`customers/${customer}/campaigns/123`));
});
test('bidding and ad editing validate their inputs', () => {
  const campaign = `customers/${customer}/campaigns/123`;
  assert.equal(googleBidding(campaign, 'maximizeConversions', '12000').campaignOperation.update.maximizeConversions.targetCpaMicros, '12000000000');
  assert.equal(googleBidding(campaign, 'targetSpend').campaignOperation.updateMask, 'targetSpend');
  assert.throws(() => googleBidding(campaign, 'unknown'));
  assert.throws(() => googleBidding(campaign, 'targetSpend', '-1'));
  assert.throws(() => googleEditSearchAd(`customers/${customer}/ads/1`, { url: 'https://geme.vn', headlines: 'a', descriptions: 'b' }));
  const ad = googleEditSearchAd(`customers/${customer}/ads/1`, { url: 'https://geme.vn', headlines: 'a\nb\nc', descriptions: 'a\nb' });
  assert.equal(ad.adOperation.update.responsiveSearchAd.headlines.length, 3);
});
test('assets can be created, linked and removed only for matching accounts', () => {
  const asset = `customers/${customer}/assets/456`, campaign = `customers/${customer}/campaigns/123`;
  assert.equal(googleCreateAsset({ type: 'SITELINK', text: 'Trang sức', url: 'https://geme.vn' }).assetOperation.create.sitelinkAsset.linkText, 'Trang sức');
  assert.equal(googleCreateAsset({ type: 'CALLOUT', text: 'Đá tự nhiên' }).assetOperation.create.calloutAsset.calloutText, 'Đá tự nhiên');
  assert.throws(() => googleCreateAsset({ type: 'SITELINK', text: 'Link', url: 'http://geme.vn' }));
  assert.throws(() => googleCreateAsset({ type: 'SITELINK', text: 'Link', url: 'https://geme.vn', description1: 'One' }));
  assert.equal(googleLinkAsset(campaign, asset, 'SITELINK').campaignAssetOperation.create.asset, asset);
  assert.throws(() => googleLinkAsset(campaign, 'customers/1111111111/assets/456', 'SITELINK'));
  assert.equal(googleRemoveAsset(`customers/${customer}/campaignAssets/123~456~2`).campaignAssetOperation.remove, `customers/${customer}/campaignAssets/123~456~2`);
});
test('website conversions validate categories and status changes', () => {
  assert.equal(googleCreateConversion({ name: 'Mua hàng', category: 'PURCHASE' }).conversionActionOperation.create.type, 'WEBPAGE');
  assert.throws(() => googleCreateConversion({ name: 'Mua hàng', category: 'INVALID' }));
  assert.equal(googleConversionStatus(`customers/${customer}/conversionActions/42`, 'HIDDEN').conversionActionOperation.updateMask, 'status');
  assert.throws(() => googleConversionStatus(`customers/${customer}/conversionActions/42`, 'REMOVED'));
});
test('shopping campaigns require a merchant, budget, bid and declaration and stay paused', () => {
  const input = { name: 'Shopping', budget: '500000', group: 'Trang sức', merchant: '5924765387', feed: 'VN', priority: '0', cpc: '5000', declaration: 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING' };
  const operations = googleShoppingCampaign(customer, input).mutateOperations;
  assert.equal(operations[1].campaignOperation.create.status, 'PAUSED');
  assert.equal(operations[2].campaignCriterionOperation.create.location.geoTargetConstant, 'geoTargetConstants/2704');
  assert.equal(operations[4].adGroupCriterionOperation.create.listingGroup.type, 'UNIT');
  assert.throws(() => googleShoppingCampaign(customer, { ...input, merchant: '' }));
  assert.throws(() => googleShoppingCampaign(customer, { ...input, cpc: '0' }));
  assert.equal(googleDeclaration(`customers/${customer}/campaigns/1`, input.declaration).campaignOperation.updateMask, 'containsEuPoliticalAdvertising');
  assert.throws(() => googleDeclaration(`customers/${customer}/campaigns/1`, 'UNSPECIFIED'));
});
test('retail Performance Max creates an all-products group in a paused campaign', () => {
  const input = { name: 'GEME', budget: '500000', group: 'Trang sức', merchant: '5924765387', feed: 'VN', url: 'https://geme.vn', declaration: 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING' };
  const operations = googlePmaxRetailCampaign(customer, input).mutateOperations;
  assert.equal(operations[1].campaignOperation.create.status, 'PAUSED');
  assert.equal(operations[2].campaignCriterionOperation.create.location.geoTargetConstant, 'geoTargetConstants/2704');
  assert.equal(operations[4].assetGroupListingGroupFilterOperation.create.type, 'UNIT_INCLUDED');
  assert.throws(() => googlePmaxRetailCampaign(customer, { ...input, url: 'http://geme.vn' }));
});
