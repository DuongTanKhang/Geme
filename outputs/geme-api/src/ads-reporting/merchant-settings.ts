import { BadRequestException, ConflictException } from '@nestjs/common';

type RecordValue = Record<string, any>;
const record = (value: unknown): RecordValue => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {};
const fail = (message: string): never => { throw new BadRequestException(message); };
const text = (value: unknown, name: string, max = 100) => {
  const result = typeof value === 'string' ? value.trim() : '';
  if (!result || result.length > max) return fail(name + ' không hợp lệ.');
  return result;
};
const days = (value: unknown, name: string) => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 365) return fail(name + ' phải từ 0 đến 365 ngày.');
  return value;
};

export function returnPolicyBody(value: unknown) {
  const data = record(value);
  const uri = text(data.uri, 'Liên kết chính sách', 2048);
  let url: URL;
  try { url = new URL(uri); } catch { return fail('Liên kết chính sách không hợp lệ.'); }
  if (url.protocol !== 'https:' || url.username || url.password) return fail('Liên kết chính sách phải dùng HTTPS.');
  if (!Array.isArray(data.countries) || !data.countries.length || data.countries.some((c: unknown) => typeof c !== 'string' || !/^[A-Z]{2}$/.test(c))) return fail('Mã quốc gia không hợp lệ.');
  const countries = [...new Set<string>(data.countries)];
  const type = data.type;
  if (!['NUMBER_OF_DAYS_AFTER_DELIVERY', 'NO_RETURNS', 'LIFETIME_RETURNS'].includes(type)) return fail('Loại chính sách không hợp lệ.');
  const policy: RecordValue = { type };
  if (type === 'NUMBER_OF_DAYS_AFTER_DELIVERY') {
    const count = days(data.days, 'Thời hạn đổi trả');
    if (count < 1) return fail('Thời hạn đổi trả phải ít nhất 1 ngày.');
    policy.days = String(count);
  }
  const methods = Array.isArray(data.methods) ? [...new Set<string>(data.methods)] : [];
  if (methods.some(m => !['BY_MAIL','IN_STORE','AT_A_KIOSK'].includes(m)) || (type !== 'NO_RETURNS' && !methods.length)) return fail('Chọn cách khách gửi trả hàng.');
  const body: RecordValue = { countries, policy, returnPolicyUri: uri, acceptDefectiveOnly: data.defectiveOnly === true, acceptExchange: data.exchange === true };
  if (methods.length && type !== 'NO_RETURNS') { body.returnMethods = methods; body.itemConditions = ['NEW']; }
  if (typeof data.label === 'string' && data.label.trim()) body.label = text(data.label, 'Tên nhãn', 50);
  return body;
}

export function shippingSettingsBody(currentValue: unknown, value: unknown) {
  const current = record(currentValue);
  const data = record(value);
  if (!current.etag || data.etag !== current.etag) throw new ConflictException('Cài đặt vận chuyển đã thay đổi. Vui lòng tải lại trước khi lưu.');
  const services: RecordValue[] = Array.isArray(current.services) ? structuredClone(current.services) : [];
  if (!Number.isSafeInteger(data.index) || data.index < -1 || data.index >= services.length) return fail('Dịch vụ vận chuyển không còn tồn tại.');
  const name = text(data.name, 'Tên dịch vụ');
  if (services.some((s, i) => i !== data.index && s.serviceName === name)) return fail('Tên dịch vụ đã tồn tại.');
  if (typeof data.active !== 'boolean') return fail('Trạng thái không hợp lệ.');
  if (data.index === -1) {
    if (!Array.isArray(data.countries) || !data.countries.length || data.countries.some((c: unknown) => typeof c !== 'string' || !/^[A-Z]{2}$/.test(c))) return fail('Quốc gia giao hàng không hợp lệ.');
    if (typeof data.currency !== 'string' || !/^[A-Z]{3}$/.test(data.currency)) return fail('Tiền tệ không hợp lệ.');
    services.push({ serviceName: name, active: data.active, deliveryCountries: [...new Set(data.countries)], currencyCode: data.currency, shipmentType: 'DELIVERY', rateGroups: [{ applicableShippingLabels: [], singleValue: { flatRate: { amountMicros: '0', currencyCode: data.currency } } }] });
  }
  const service = services[data.index === -1 ? services.length - 1 : data.index];
  if (data.index === -1 && (data.simpleTime == null || data.flatRate == null)) return fail('Cần nhập thời gian và phí giao hàng.');
  service.serviceName = name;
  service.active = data.active;
  if (data.simpleTime != null) {
    const old = record(service.deliveryTime);
    if (old.transitTimeTable || old.warehouseBasedDeliveryTimes?.length) return fail('Dịch vụ dùng lịch giao hàng nâng cao, không thể sửa thời gian tại đây.');
    const t = record(data.simpleTime);
    const minHandlingDays = days(t.minHandlingDays, 'Ngày xử lý tối thiểu'), maxHandlingDays = days(t.maxHandlingDays, 'Ngày xử lý tối đa');
    const minTransitDays = days(t.minTransitDays, 'Ngày giao tối thiểu'), maxTransitDays = days(t.maxTransitDays, 'Ngày giao tối đa');
    if (minHandlingDays > maxHandlingDays || minTransitDays > maxTransitDays) return fail('Số ngày tối thiểu phải nhỏ hơn hoặc bằng tối đa.');
    service.deliveryTime = { ...old, minHandlingDays, maxHandlingDays, minTransitDays, maxTransitDays };
  }
  if (data.flatRate != null) {
    const groups = service.rateGroups;
    if (!Array.isArray(groups) || groups.length !== 1 || !groups[0]?.singleValue?.flatRate || groups[0].mainTable || groups[0].subtables?.length) return fail('Biểu phí này có điều kiện nâng cao, không thể sửa bằng phí cố định.');
    const amount = data.flatRate;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(Math.round(amount * 1_000_000))) return fail('Phí vận chuyển không hợp lệ.');
    groups[0].singleValue.flatRate.amountMicros = String(Math.round(amount * 1_000_000));
  }
  return { name: current.name, etag: current.etag, services, ...(Array.isArray(current.warehouses) ? { warehouses: current.warehouses } : {}) };
}

export function productTextChanges(currentValue: unknown, changesValue: unknown, originalValue: unknown) {
  const current = record(currentValue), changes = record(changesValue), original = record(originalValue);
  const attributes = record(current.productAttributes);
  const result: RecordValue = {};
  for (const [key, value] of Object.entries(changes)) {
    if (!['title','description','imageLink','link'].includes(key)) return fail('Thông tin sản phẩm không được hỗ trợ.');
    if (typeof value !== 'string' || !value.trim() || value.length > (key === 'description' ? 5000 : key === 'title' ? 150 : 2048)) return fail('Giá trị sản phẩm không hợp lệ.');
    if (String(attributes[key] || '') !== String(original[key] || '')) throw new ConflictException('Sản phẩm đã thay đổi trên Google. Vui lòng tải lại.');
    if (key === 'imageLink' || key === 'link') {
      let url: URL;
      try { url = new URL(value); } catch { return fail('Đường dẫn sản phẩm không hợp lệ.'); }
      if (url.protocol !== 'https:' || url.username || url.password) return fail('Đường dẫn phải dùng HTTPS.');
    }
    result[key] = value.trim();
  }
  if (!Object.keys(result).length) return fail('Chưa có thông tin cần thay đổi.');
  return result;
}
