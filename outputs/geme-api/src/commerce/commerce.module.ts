import { Module } from "@nestjs/common";
import { CommerceController } from "./commerce.controller.js";
import { CommerceService } from "./commerce.service.js";
import { AdminGlobalSearchService } from "./admin-global-search.service.js";
import { Pos365Module } from "../pos365/pos365.module.js";
import { MediaModule } from "../media/media.module.js";
import { OperationsController } from "../operations/operations.controller.js";
import { OperationsService } from "../operations/operations.service.js";
import { NewArrivalsController } from "./new-arrivals.controller.js";
import { NewArrivalsService } from "./new-arrivals.service.js";
import { SePayBankAccountService } from "../sepay/sepay-bank-account.service.js";
import { LoyaltyService } from "../loyalty/loyalty.service.js";
import { OptionalAegisCustomerGuard } from "../auth/aegis-customer.guard.js";
import { CustomerPoliciesService } from "./customer-policies.service.js";
import { InventoryReadService } from "./inventory-read.service.js";
import { CatalogReadService } from "./catalog-read.service.js";
import { CatalogManagementService } from "./catalog-management.service.js";
import { ProductReviewsService } from "./product-reviews.service.js";
import { SitemapController } from "./sitemap.controller.js";

@Module({ imports: [Pos365Module, MediaModule], controllers: [CommerceController, NewArrivalsController, OperationsController, SitemapController], providers: [AdminGlobalSearchService, CommerceService, CustomerPoliciesService, InventoryReadService, CatalogReadService, CatalogManagementService, NewArrivalsService, OperationsService, SePayBankAccountService, LoyaltyService, ProductReviewsService, OptionalAegisCustomerGuard], exports: [CommerceService, NewArrivalsService, InventoryReadService, CatalogReadService, SePayBankAccountService, LoyaltyService] })
export class CommerceModule {}

