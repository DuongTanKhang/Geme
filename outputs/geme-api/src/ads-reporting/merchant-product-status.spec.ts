import test from 'node:test';
import assert from 'node:assert/strict';
import { MerchantApiService } from './merchant-api.service.js';

test('product list joins Google report status by full product ID across pages', async () => {
  const service = new MerchantApiService(null as never, null as never) as any;
  service.merchantId = () => '123';
  service.accessToken = async () => 'test';
  service.prepare = async () => ({ method: { id: 'products_v1.accounts.products.list' }, input: {} });
  service.call = async () => ({ products: [
    { name: 'accounts/123/products/vi~VN~A' }, { name: 'accounts/123/products/vi~VN~B', archived: true },
  ] });
  let calls = 0;
  service.json = async (_url: string, init: RequestInit) => {
    calls++;
    return JSON.parse(String(init.body)).pageToken ? { results: [] } : {
      results: [{ productView: { id: 'vi~VN~A', aggregatedReportingContextStatus: 'ELIGIBLE' } }], nextPageToken: 'next',
    };
  };
  const first = await service.preview({}, {});
  assert.equal(first.result.products[0].gemeReportingStatus, 'ELIGIBLE');
  assert.equal(first.result.products[1].gemeReportingStatus, null);
  await service.preview({}, {});
  assert.equal(calls, 2);
});

test('report failure leaves product destination status intact', async () => {
  const service = new MerchantApiService(null as never, null as never) as any;
  service.prepare = async () => ({ method: { id: 'products_v1.accounts.products.list' }, input: {} });
  service.call = async () => ({ products: [{ name: 'accounts/123/products/vi~VN~A', productStatus: { destinationStatuses: [{ approvedCountries: ['VN'] }] } }] });
  service.productReportingStatuses = async () => { throw Error('unavailable'); };
  const result = await service.preview({}, {});
  assert.equal(result.result.products[0].gemeReportingStatus, null);
  assert.deepEqual(result.result.products[0].productStatus.destinationStatuses[0].approvedCountries, ['VN']);
});
