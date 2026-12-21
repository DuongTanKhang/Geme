export const OPERATION_VIEWS = {
  goals: { label: "Mục tiêu chuyển đổi", query: "SELECT campaign_conversion_goal.resource_name, campaign_conversion_goal.campaign, campaign_conversion_goal.category, campaign_conversion_goal.origin, campaign_conversion_goal.biddable FROM campaign_conversion_goal LIMIT 5000", root: "campaignConversionGoal", columns: ["campaign", "category", "origin", "biddable"] },
  experiments: { label: "Thử nghiệm", query: "SELECT experiment.resource_name, experiment.name, experiment.status, experiment.type, experiment.start_date, experiment.end_date FROM experiment LIMIT 5000", root: "experiment", columns: ["name", "status", "type", "startDate", "endDate"] },
  experimentArms: { label: "Nhánh thử nghiệm", query: "SELECT experiment_arm.resource_name, experiment_arm.name, experiment_arm.experiment, experiment_arm.control, experiment_arm.traffic_split, experiment_arm.in_design_campaigns FROM experiment_arm LIMIT 5000", root: "experimentArm", columns: ["name", "experiment", "control", "trafficSplit", "inDesignCampaigns"] },
  lists: { label: "Danh sách dùng chung", query: "SELECT shared_set.resource_name, shared_set.name, shared_set.type, shared_set.status FROM shared_set LIMIT 5000", root: "sharedSet", columns: ["name", "type", "status"] },
  listItems: { label: "Từ khóa trong danh sách", query: "SELECT shared_criterion.resource_name, shared_criterion.shared_set, shared_criterion.keyword.text, shared_criterion.keyword.match_type FROM shared_criterion LIMIT 5000", root: "sharedCriterion", columns: ["sharedSet", "keyword"] },
  listLinks: { label: "Danh sách theo chiến dịch", query: "SELECT campaign_shared_set.resource_name, campaign_shared_set.campaign, campaign_shared_set.shared_set, campaign_shared_set.status FROM campaign_shared_set LIMIT 5000", root: "campaignSharedSet", columns: ["campaign", "sharedSet", "status"] },
  budgets: { label: "Ngân sách dùng chung", query: "SELECT campaign_budget.resource_name, campaign_budget.name, campaign_budget.amount_micros, campaign_budget.explicitly_shared FROM campaign_budget WHERE campaign_budget.explicitly_shared = TRUE LIMIT 5000", root: "campaignBudget", columns: ["name", "amountMicros", "explicitlyShared"] },
  assets: { label: "Thành phần & nhóm sản phẩm", query: "SELECT asset_group_listing_group_filter.resource_name, asset_group_listing_group_filter.asset_group, asset_group_listing_group_filter.type, asset_group_listing_group_filter.parent_listing_group_filter FROM asset_group_listing_group_filter LIMIT 5000", root: "assetGroupListingGroupFilter", columns: ["assetGroup", "type", "parentListingGroupFilter"] },
  assetLinks: { label: "Thành phần trong nhóm", query: "SELECT asset_group_asset.resource_name, asset_group_asset.asset_group, asset_group_asset.asset, asset_group_asset.field_type, asset_group_asset.status FROM asset_group_asset LIMIT 5000", root: "assetGroupAsset", columns: ["assetGroup", "asset", "fieldType", "status"] },
  shoppingGroups: { label: "Nhóm sản phẩm Shopping", query: "SELECT ad_group_criterion.resource_name, ad_group_criterion.ad_group, ad_group_criterion.listing_group.type, ad_group_criterion.listing_group.parent_ad_group_criterion FROM ad_group_criterion WHERE ad_group_criterion.type = 'LISTING_GROUP' LIMIT 5000", root: "adGroupCriterion", columns: ["adGroup", "listingGroup"] },
  account: { label: "Quản trị tài khoản", query: "SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone, customer.status, customer.manager FROM customer LIMIT 1", root: "customer", columns: ["id", "descriptiveName", "currencyCode", "timeZone", "status", "manager"] },
  access: { label: "Người có quyền truy cập", query: "SELECT customer_user_access.resource_name, customer_user_access.email_address, customer_user_access.access_role FROM customer_user_access LIMIT 5000", root: "customerUserAccess", columns: ["emailAddress", "accessRole"] },
  invitations: { label: "Lời mời truy cập", query: "SELECT customer_user_access_invitation.resource_name, customer_user_access_invitation.email_address, customer_user_access_invitation.access_role, customer_user_access_invitation.invitation_status FROM customer_user_access_invitation LIMIT 5000", root: "customerUserAccessInvitation", columns: ["emailAddress", "accessRole", "invitationStatus"] },
  billing: { label: "Thanh toán", query: "SELECT billing_setup.resource_name, billing_setup.status, billing_setup.start_date_time, billing_setup.end_date_time FROM billing_setup LIMIT 100", root: "billingSetup", columns: ["status", "startDateTime", "endDateTime"] },
  accountBudgets: { label: "Ngân sách thanh toán", query: "SELECT account_budget.resource_name, account_budget.status, account_budget.approved_spending_limit_micros FROM account_budget LIMIT 100", root: "accountBudget", columns: ["status", "approvedSpendingLimitMicros"] },
} as const;
export type OperationView = keyof typeof OPERATION_VIEWS;
export function operationResource(customer: string, collection: string, resource: string) {
  if (!/^\d{10}$/.test(customer) || !/^[A-Za-z]+$/.test(collection) || !new RegExp(`^customers/${customer}/${collection}/[A-Za-z0-9~_-]+$`).test(resource)) throw new Error("Tài nguyên không thuộc tài khoản đã chọn.");
  return resource;
}
export function googleGoalUpdate(customer: string, resource: string, biddable: boolean) {
  return { update: { resourceName: operationResource(customer, "campaignConversionGoals", resource), biddable }, updateMask: "biddable" };
}
export function googleSharedKeywords(customer: string, name: string, keywords: string[]) {
  if (!/^\d{10}$/.test(customer) || !name.trim() || name.length > 255 || !keywords.length || keywords.length > 1000 || keywords.some(k => !k.trim() || k.length > 80)) throw new Error("Kiểm tra tên danh sách và từ khóa.");
  const shared = `customers/${customer}/sharedSets/-1`;
  return { partialFailure: false, mutateOperations: [
    { sharedSetOperation: { create: { resourceName: shared, name: name.trim(), type: "NEGATIVE_KEYWORDS", status: "ENABLED" } } },
    ...[...new Set(keywords.map(k => k.trim()))].map(text => ({ sharedCriterionOperation: { create: { sharedSet: shared, keyword: { text, matchType: "PHRASE" } } } })),
  ] };
}
export function googleSharedBudget(customer: string, name: string, amount: number) {
  if (!/^\d{10}$/.test(customer) || !name.trim() || name.length > 255 || !Number.isSafeInteger(Math.round(amount * 1e6)) || amount <= 0) throw new Error("Tên hoặc ngân sách không hợp lệ.");
  return { partialFailure: false, mutateOperations: [{ campaignBudgetOperation: { create: { name: name.trim(), amountMicros: String(Math.round(amount * 1e6)), deliveryMethod: "STANDARD", explicitlyShared: true } } }] };
}
export function googleExperimentDraft(customer: string, name: string, type: "SEARCH_CUSTOM" | "DISPLAY_CUSTOM", startDate: string, endDate: string) {
  if (!/^\d{10}$/.test(customer) || !name.trim() || name.length > 100 || !["SEARCH_CUSTOM", "DISPLAY_CUSTOM"].includes(type)) throw new Error("Tên hoặc loại thử nghiệm không hợp lệ.");
  const valid = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
  if (!valid(startDate) || !valid(endDate) || startDate >= endDate) throw new Error("Ngày thử nghiệm không hợp lệ.");
  return { partialFailure: false, mutateOperations: [{ experimentOperation: { create: { name: name.trim(), type, suffix: "[GEME]", status: "SETUP", startDate, endDate } } }] };
}
export function googleExperimentArms(customer: string, experiment: string, campaign: string, split: number) {
  if (!Number.isInteger(split) || split < 1 || split > 99) throw new Error("Tỷ lệ phải từ 1 đến 99.");
  operationResource(customer, "experiments", experiment); operationResource(customer, "campaigns", campaign);
  return { partialFailure: false, mutateOperations: [
    { experimentArmOperation: { create: { experiment, campaigns: [campaign], name: "Nhóm đối chứng", control: true, trafficSplit: 100 - split } } },
    { experimentArmOperation: { create: { experiment, name: "Nhóm thử nghiệm", control: false, trafficSplit: split } } },
  ] };
}
export function googleProductUnit(customer: string, kind: "pmax" | "shopping", parent: string, owner: string, item: string, included: boolean) {
  if (!item.trim() || item.length > 100) throw new Error("Nhập mã sản phẩm Shopping hợp lệ.");
  if (kind === "pmax") return { partialFailure: false, mutateOperations: [{ assetGroupListingGroupFilterOperation: { create: {
    assetGroup: operationResource(customer, "assetGroups", owner), parentListingGroupFilter: operationResource(customer, "assetGroupListingGroupFilters", parent),
    type: included ? "UNIT_INCLUDED" : "UNIT_EXCLUDED", listingSource: "SHOPPING", caseValue: { productItemId: { value: item.trim() } },
  } } }] };
  return { partialFailure: false, mutateOperations: [{ adGroupCriterionOperation: { create: {
    adGroup: operationResource(customer, "adGroups", owner), negative: !included, listingGroup: { type: "UNIT", parentAdGroupCriterion: operationResource(customer, "adGroupCriteria", parent), caseValue: { productItemId: { value: item.trim() } } },
  } } }] };
}
