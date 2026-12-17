import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { AdminAuthGuard } from '../admin-auth/admin-auth.guard.js';
import { RequireAdminPermissions } from '../admin-auth/admin-permissions.js';
import type { AdminIdentity } from '../admin-auth/admin-auth.service.js';
import { MerchantApiService } from './merchant-api.service.js';

@Controller('admin/marketing/gmc')
@UseGuards(AdminAuthGuard)
export class MerchantApiController {
  constructor(private readonly merchant:MerchantApiService){}
  @Get('status') @RequireAdminPermissions('marketing.read') status(){return this.merchant.status();}
  @Get('api-catalog') @RequireAdminPermissions('marketing.read') catalog(){return this.merchant.catalog();}
  @Post('api-preview') @RequireAdminPermissions('marketing.read') preview(@Body() body:unknown,@Req() req:{adminIdentity:AdminIdentity}){return this.merchant.preview(body,req.adminIdentity);}
  @Post('api-execute') @RequireAdminPermissions('gmc.manage') execute(@Body() body:unknown,@Req() req:{adminIdentity:AdminIdentity}){return this.merchant.execute(body,req.adminIdentity);}
  @Post('settings-preview') @RequireAdminPermissions('marketing.read') settingsPreview(@Body() body:unknown,@Req() req:{adminIdentity:AdminIdentity}){return this.merchant.settingsChange(body,req.adminIdentity);}
  @Post('settings-save') @RequireAdminPermissions('gmc.manage') settingsSave(@Body() body:unknown,@Req() req:{adminIdentity:AdminIdentity}){return this.merchant.settingsChange(body,req.adminIdentity,true);}
}
