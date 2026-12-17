import test from 'node:test';
import assert from 'node:assert/strict';
import { productTextChanges, returnPolicyBody, shippingSettingsBody } from './merchant-settings.js';

const policy = { uri:'https://geme.vn/chinh-sach/doi-tra', countries:['VN'], type:'NUMBER_OF_DAYS_AFTER_DELIVERY', days:1, methods:['BY_MAIL'], defectiveOnly:true, exchange:true };
const shipping = { name:'accounts/5924765387/shippingSettings', etag:'rev1', warehouses:[{name:'Kho'}], services:[{
  serviceName:'Giao hàng', active:true, currencyCode:'VND', deliveryCountries:['VN'],
  deliveryTime:{minHandlingDays:0,maxHandlingDays:1,minTransitDays:1,maxTransitDays:3},
  rateGroups:[{applicableShippingLabels:[],singleValue:{flatRate:{amountMicros:'20000000000',currencyCode:'VND'}}}]
}] };

test('return policy uses delivery-based days and explicit exchange settings', () => {
  const body=returnPolicyBody(policy);
  assert.deepEqual(body.policy,{type:'NUMBER_OF_DAYS_AFTER_DELIVERY',days:'1'});
  assert.equal(body.acceptDefectiveOnly,true);
  assert.equal(body.acceptExchange,true);
  assert.deepEqual(body.returnMethods,['BY_MAIL']);
});
test('invalid policy inputs are rejected', () => {
  for (const patch of [{uri:'http://geme.vn'}, {days:0}, {countries:['Vietnam']}, {methods:[]}, {type:'UNKNOWN'}])
    assert.throws(()=>returnPolicyBody({...policy,...patch}));
  assert.equal(returnPolicyBody({...policy,type:'NO_RETURNS',methods:[]}).returnMethods,undefined);
});
test('shipping update preserves other settings and does not mutate input', () => {
  const body=shippingSettingsBody(shipping,{index:0,etag:'rev1',name:'Giao nhanh',active:false,flatRate:25000});
  assert.equal(body.services[0].rateGroups[0].singleValue.flatRate.amountMicros,'25000000000');
  assert.equal(body.services[0].active,false);
  assert.deepEqual(body.warehouses,shipping.warehouses);
  assert.equal(shipping.services[0].serviceName,'Giao hàng');
  assert.equal(shipping.services[0].rateGroups[0].singleValue.flatRate.amountMicros,'20000000000');
});
test('shipping rejects stale revisions, complex rate edits and invalid dates', () => {
  const edit={index:0,etag:'rev1',name:'Giao nhanh',active:true};
  assert.throws(()=>shippingSettingsBody(shipping,{...edit,etag:'old'}));
  assert.throws(()=>shippingSettingsBody(shipping,{...edit,simpleTime:{minHandlingDays:2,maxHandlingDays:1,minTransitDays:1,maxTransitDays:2}}));
  const complex=structuredClone(shipping);complex.services[0].rateGroups[0].singleValue={flatRate:{amountMicros:'0',currencyCode:'VND'}};complex.services[0].rateGroups.push(complex.services[0].rateGroups[0]);
  assert.throws(()=>shippingSettingsBody(complex,{...edit,flatRate:0}));
});
test('new flat-rate service retains existing services', () => {
  const body=shippingSettingsBody(shipping,{index:-1,etag:'rev1',name:'Giao tỉnh',active:true,countries:['VN'],currency:'VND',flatRate:30000,simpleTime:{minHandlingDays:0,maxHandlingDays:1,minTransitDays:1,maxTransitDays:4}});
  assert.equal(body.services.length,2);
  assert.equal(body.services[1].rateGroups[0].singleValue.flatRate.amountMicros,'30000000000');
});
test('product changes restrict fields, URLs and stale values', () => {
  const product={productAttributes:{title:'Nhẫn bạc',imageLink:'https://geme.vn/a.jpg'}};
  assert.deepEqual(productTextChanges(product,{title:'Nhẫn bạc 925'},{title:'Nhẫn bạc'}),{title:'Nhẫn bạc 925'});
  assert.throws(()=>productTextChanges(product,{price:100},{price:100}));
  assert.throws(()=>productTextChanges(product,{imageLink:'http://example.com/a'},{imageLink:'https://geme.vn/a.jpg'}));
  assert.throws(()=>productTextChanges(product,{title:'Tên mới'},{title:'Tên cũ'}));
  assert.throws(()=>productTextChanges(product,{},{}));
});
