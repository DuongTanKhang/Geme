import { Module } from "@nestjs/common";
import { AdsReportingController } from "./ads-reporting.controller.js";
import { AdsReportingService } from "./ads-reporting.service.js";
import { GoogleAdsSavedReportsService } from "./google-ads-saved-reports.service.js";
import { GoogleAdsSavedReportsController } from "./google-ads-saved-reports.controller.js";
import { GoogleAdsController } from "./google-ads.controller.js";
import { GoogleAdsApiService } from "./google-ads-api.service.js";
import { MerchantApiController } from "./merchant-api.controller.js";
import { MerchantApiService } from "./merchant-api.service.js";
import { ChatgptAdsController, ChatgptCatalogPublicController } from "./chatgpt-ads.controller.js";
import { ChatgptAdsService } from "./chatgpt-ads.service.js";
import { ChatgptCatalogService } from "./chatgpt-catalog.service.js";
import { ChatgptCatalogSyncService } from "./chatgpt-catalog-sync.service.js";
import { ChatgptConversionWorker } from "./chatgpt-conversion-worker.service.js";
import { CatalogReadService } from "../commerce/catalog-read.service.js";
import { AdsSpendSyncService } from "./ads-spend-sync.service.js";
import { AdsSpendSyncController } from "./ads-spend-sync.controller.js";
import { CatalogAuditService } from "./catalog-audit.service.js";
import { CatalogAuditController } from "./catalog-audit.controller.js";
import { GmcCatalogSyncService } from "./gmc-catalog-sync.service.js";
import { GmcCatalogWorker } from "./gmc-catalog-worker.service.js";
import { GmcCategoryVisibilityService } from "./gmc-category-visibility.service.js";
import { GmcCatalogReadinessService } from "./gmc-catalog-readiness.service.js";
import { GmcPosPriceCheckJob } from "./gmc-pos-price-check.job.js";
import { Pos365Module } from "../pos365/pos365.module.js";
import { GoogleDataManagerService } from "./google-data-manager.service.js";
import { GoogleCustomerMatchService } from "./google-customer-match.service.js";
import { GoogleCustomerMatchController } from "./google-customer-match.controller.js";

@Module({ imports: [Pos365Module], controllers: [GoogleAdsSavedReportsController, AdsReportingController, AdsSpendSyncController, CatalogAuditController, GoogleAdsController, GoogleCustomerMatchController, MerchantApiController, ChatgptAdsController, ChatgptCatalogPublicController], providers: [GoogleAdsSavedReportsService, AdsReportingService, AdsSpendSyncService, CatalogAuditService, GmcCatalogSyncService, GmcCatalogWorker, GmcCategoryVisibilityService, GmcCatalogReadinessService, GmcPosPriceCheckJob, GoogleAdsApiService, GoogleDataManagerService, GoogleCustomerMatchService, MerchantApiService, ChatgptAdsService, ChatgptCatalogService, ChatgptCatalogSyncService, ChatgptConversionWorker, CatalogReadService] })
export class AdsReportingModule {}

