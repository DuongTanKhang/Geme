import { googleCampaignLocation } from "./google-ads-manager-utils.ts";

export type VisualType = "DISPLAY" | "DEMAND_GEN";
export type VisualDraft = { business: string; landscape: string; square: string; logo: string; longHeadline: string; format?: "image" | "video"; youtubeId?: string };
export function googleVisualCampaign(customer: string, type: VisualType, draft: VisualDraft, common: {
  name: string; budget: number; group: string; url: string; headlines: string[]; descriptions: string[]; declaration: string; location: string; goal?: "sales" | "leads" | "traffic";
}) {
  if (!/^\d{10}$/.test(customer) || !["DISPLAY", "DEMAND_GEN"].includes(type)) throw new Error("Tài khoản hoặc loại chiến dịch không hợp lệ.");
  if (!/^geoTargetConstants\/\d+$/.test(common.location)) throw new Error("Khu vực quảng cáo không hợp lệ.");
  const uploads: Array<{ assetOperation: { create: { resourceName: string; name: string; imageAsset?: { data: string }; youtubeVideoAsset?: { youtubeVideoId: string } } } }> = [];
  const image = (value: string) => {
    const upload = value.match(/^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/);
    if (upload) {
      if (upload[1].length > 245760) throw new Error("Mỗi ảnh tải lên tối đa 180 KB.");
      const resource = `customers/${customer}/assets/-${uploads.length + 4}`;
      uploads.push({ assetOperation: { create: { resourceName: resource, name: `${common.name.slice(0, 100)} - ảnh ${uploads.length + 1}`, imageAsset: { data: upload[1] } } } });
      return { asset: resource };
    }
    if (!new RegExp(`^customers/${customer}/assets/\\d+$`).test(value)) throw new Error("Chọn đủ ảnh ngang, ảnh vuông và logo từ tài sản của tài khoản.");
    return { asset: value };
  };
  const video = type === "DEMAND_GEN" && draft.format === "video";
  const marketing = video ? null : image(draft.landscape), square = video ? null : image(draft.square), logo = image(draft.logo);
  let videoAsset = "";
  if (video) {
    const raw = (draft.youtubeId || "").trim();
    let id = raw;
    try {
      const url = new URL(raw);
      if (["www.youtube.com", "youtube.com", "m.youtube.com"].includes(url.hostname)) id = url.searchParams.get("v") || url.pathname.match(/^\/(?:shorts|embed)\/([^/]+)/)?.[1] || "";
      else if (url.hostname === "youtu.be") id = url.pathname.slice(1);
      else throw new Error();
    } catch { /* An 11-character YouTube ID is also accepted. */ }
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) throw new Error("Nhập URL hoặc mã video YouTube hợp lệ.");
    if (!draft.longHeadline.trim() || draft.longHeadline.length > 90) throw new Error("Nhập tiêu đề dài tối đa 90 ký tự.");
    videoAsset = `customers/${customer}/assets/-${uploads.length + 4}`;
    uploads.push({ assetOperation: { create: { resourceName: videoAsset, name: `${common.name.slice(0, 100)} - video`, youtubeVideoAsset: { youtubeVideoId: id } } } });
  }
  if (!draft.business.trim() || draft.business.trim().length > 25) throw new Error("Tên doanh nghiệp tối đa 25 ký tự.");
  if (type === "DISPLAY" && (!draft.longHeadline.trim() || draft.longHeadline.length > 90)) throw new Error("Nhập tiêu đề dài tối đa 90 ký tự.");
  const url = new URL(common.url);
  if (url.protocol !== "https:" || common.headlines.length < 1 || common.headlines.some(x => x.length > 30) || common.descriptions.length < 1 || common.descriptions.some(x => x.length > 90)) throw new Error("Kiểm tra trang đích, tiêu đề và mô tả.");
  const budget = `customers/${customer}/campaignBudgets/-1`, campaign = `customers/${customer}/campaigns/-2`, group = `customers/${customer}/adGroups/-3`;
  const creative = type === "DISPLAY"
    ? { responsiveDisplayAd: { marketingImages: [marketing], squareMarketingImages: [square], squareLogoImages: [logo], headlines: common.headlines.map(text => ({ text })), longHeadline: { text: draft.longHeadline.trim() }, descriptions: common.descriptions.map(text => ({ text })), businessName: { text: draft.business.trim() } } }
    : video ? { demandGenVideoResponsiveAd: { videos: [{ asset: videoAsset }], logoImages: [logo], headlines: common.headlines.map(text => ({ text })), longHeadlines: [{ text: draft.longHeadline.trim() }], descriptions: common.descriptions.map(text => ({ text })), businessName: { text: draft.business.trim() } } }
    : { demandGenMultiAssetAd: { marketingImages: [marketing], squareMarketingImages: [square], logoImages: [logo], headlines: common.headlines.map(text => ({ text })), descriptions: common.descriptions.map(text => ({ text })), businessName: { text: draft.business.trim() } } };
  return { partialFailure: false, mutateOperations: [
    ...uploads,
    { campaignBudgetOperation: { create: { resourceName: budget, name: `${common.name} - ngân sách`, amountMicros: String(Math.round(common.budget * 1e6)), deliveryMethod: "STANDARD", explicitlyShared: false } } },
    { campaignOperation: { create: { resourceName: campaign, name: common.name, status: "PAUSED", advertisingChannelType: type, containsEuPoliticalAdvertising: common.declaration, campaignBudget: budget, ...(common.goal === "traffic" ? { targetSpend: {} } : { maximizeConversions: {} }) } } },
    ...(type === "DISPLAY" ? [googleCampaignLocation(customer, campaign, common.location)] : []),
    { adGroupOperation: { create: { resourceName: group, campaign, name: common.group || "Nhóm quảng cáo 1", status: "PAUSED", ...(type === "DISPLAY" ? { type: "DISPLAY_STANDARD" } : {}) } } },
    ...(type === "DEMAND_GEN" ? [{ adGroupCriterionOperation: { create: { adGroup: group, location: { geoTargetConstant: common.location } } } }] : []),
    { adGroupAdOperation: { create: { adGroup: group, status: "PAUSED", ad: { finalUrls: [url.href], ...creative } } } },
  ] };
}
