import { Module } from "@nestjs/common";
import { AdsReportingController } from "./ads-reporting.controller.js";
import { AdsReportingService } from "./ads-reporting.service.js";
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

@Module({ controllers: [AdsReportingController, GoogleAdsController, MerchantApiController, ChatgptAdsController, ChatgptCatalogPublicController], providers: [AdsReportingService, GoogleAdsApiService, MerchantApiService, ChatgptAdsService, ChatgptCatalogService, ChatgptCatalogSyncService, ChatgptConversionWorker, CatalogReadService] })
export class AdsReportingModule {}
