import test from 'node:test';
import assert from 'node:assert/strict';
import { filterMerchantProducts, normalizeMerchantProductFilter } from './merchant-product-filter.js';

const products = [
  { offerId: 'A', archived: true, productAttributes: { title: 'Nhẫn Ngọc Bích' } },
  { offerId: 'B', productAttributes: { title: 'Dây chuyền Đá' } },
  { offerId: 'C', archived: false, productAttributes: { title: 'Nhẫn Ngọc Bích' } },
];
test('filter across all products, including omitted archived=false', () => {
  const filter = normalizeMerchantProductFilter({ visibility: 'active', search: 'day chuyen da' }, {});
  assert.deepEqual(filterMerchantProducts(products, filter).products.map(p => p.offerId), ['B']);
  assert.equal(filterMerchantProducts(products, normalizeMerchantProductFilter({ visibility: 'archived' }, {})).totalSize, 1);
});
test('pagination applies after filtering and rejects invalid cursors', () => {
  const first = filterMerchantProducts(products, normalizeMerchantProductFilter({ visibility: 'active' }, { pageSize: 1 }));
  assert.equal(first.totalSize, 2); assert.equal(first.nextPageToken, 'geme:1');
  const second = filterMerchantProducts(products, normalizeMerchantProductFilter({ visibility: 'active' }, { pageSize: 1, pageToken: first.nextPageToken }));
  assert.equal(second.products[0].offerId, 'C');
  assert.throws(() => normalizeMerchantProductFilter({}, { pageToken: 'invalid' }));
});

test('pending filter matches Google review status before pagination', () => {
  const rows = [
    { offerId: 'A', archived: true, gemeReportingStatus: 'PENDING' },
    { offerId: 'B', gemeReportingStatus: 'PENDING', productAttributes: { excludedDestinations: ['SHOPPING_ADS', 'FREE_LISTINGS'] } },
    { offerId: 'C', gemeReportingStatus: 'ELIGIBLE' },
    { offerId: 'D', productStatus: { destinationStatuses: [{ pendingCountries: ['VN'] }] } },
  ];
  const page = filterMerchantProducts(rows, normalizeMerchantProductFilter({ visibility: 'pending' }, { pageSize: 1 }));
  assert.equal(page.totalSize, 2);
  assert.deepEqual(page.products.map(p => p.offerId), ['B']);
  const next = filterMerchantProducts(rows, normalizeMerchantProductFilter({ visibility: 'pending' }, { pageSize: 1, pageToken: page.nextPageToken }));
  assert.deepEqual(next.products.map(p => p.offerId), ['D']);
});
