import { Global, Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module.js";
import { PrivatePreviewService } from "./private-preview.service.js";
import { PrivatePreviewController } from "./private-preview.controller.js";

@Global()
@Module({ imports: [PrismaModule], controllers: [PrivatePreviewController], providers: [PrivatePreviewService], exports: [PrivatePreviewService] })
export class PrivatePreviewModule {}
