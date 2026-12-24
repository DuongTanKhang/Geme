import { Module } from "@nestjs/common";
import { AdminAuthModule } from "../admin-auth/admin-auth.module.js";
import { CommerceModule } from "../commerce/commerce.module.js";
import { CollectionsController } from "./collections.controller.js";
import { CollectionsService } from "./collections.service.js";

@Module({ imports: [AdminAuthModule, CommerceModule], controllers: [CollectionsController], providers: [CollectionsService] })
export class CollectionsModule {}
