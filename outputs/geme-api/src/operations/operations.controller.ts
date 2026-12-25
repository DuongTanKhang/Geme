import { Body, Controller, Get, NotFoundException, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { AdminAuthGuard } from "../admin-auth/admin-auth.guard.js";
import { RequireAdminPermissions } from "../admin-auth/admin-permissions.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { OperationsService } from "./operations.service.js";
import { SePayBankAccountService } from "../sepay/sepay-bank-account.service.js";

type AdminRequest = { adminIdentity: AdminIdentity };
type MediaResponse = { setHeader(name: string, value: string): void; end(data?: Uint8Array): void };

@Controller()
@UseGuards(AdminAuthGuard)
export class OperationsController {
  constructor(private readonly operations: OperationsService, private readonly sepayBankAccount: SePayBankAccountService) {}

  @Get("operations/dashboard")
  @RequireAdminPermissions("dashboard.read")
  dashboard() { return this.operations.dashboard(); }

  @Get("returns")
  @RequireAdminPermissions("returns.read")
  returns(@Query() query: Record<string, string>) { return this.operations.listReturns(query.limit, query); }

  @Get("returns/exchange-products")
  @RequireAdminPermissions("returns.read")
  exchangeProducts(@Query("search") search?: string) { return this.operations.listReturnExchangeProducts(search); }

  @Get("operations/return-eligible-orders")
  @RequireAdminPermissions("returns.read")
  returnEligibleOrders(@Query("limit") limit?: string, @Query("q") search?: string, @Query("phone") phone?: string) { return this.operations.returnEligibleOrders(limit, search, phone); }

  @Get("operations/cod-eligible-orders")
  @RequireAdminPermissions("finance.read")
  codEligibleOrders(@Query("limit") limit?: string) { return this.operations.codEligibleOrders(limit); }

  @Post("orders/:orderId/returns")
  @RequireAdminPermissions("returns.create")
  createReturn(@Param("orderId") orderId: string, @Req() request: AdminRequest, @Body() body: Record<string, any>) {
    return this.operations.createReturn(orderId, request.adminIdentity, body);
  }

  @Patch("returns/:id/status")
  @RequireAdminPermissions("returns.manage")
  updateReturn(@Param("id") id: string, @Req() request: AdminRequest, @Body() body: Record<string, any>) {
    return this.operations.updateReturnStatus(id, request.adminIdentity, body);
  }

  @Patch("returns/:id/exchange")
  @RequireAdminPermissions("returns.manage")
  chooseExchange(@Param("id") id: string, @Req() request: AdminRequest, @Body() body: Record<string, any>) {
    return this.operations.chooseReturnExchange(id, request.adminIdentity, body);
  }

  @Post("returns/:id/exchange/complete")
  @RequireAdminPermissions("returns.manage")
  completeExchange(@Param("id") id: string, @Req() request: AdminRequest, @Body() body: Record<string, any>) {
    return this.operations.completeReturnExchange(id, request.adminIdentity, body);
  }

  @Post("returns/:id/exchange/cancel")
  @RequireAdminPermissions("returns.manage")
  cancelExchange(@Param("id") id: string, @Req() request: AdminRequest, @Body() body: Record<string, any>) {
    return this.operations.cancelReturnExchange(id, request.adminIdentity, body.reason);
  }

  @Get("returns/:id/exchange-qr")
  @RequireAdminPermissions("returns.read")
  async exchangeQr(@Param("id") id: string) {
    const [exchange, bankQr] = await Promise.all([this.operations.getReturnExchange(id), this.sepayBankAccount.getPublicQrSettings()]);
    if (!exchange) throw new NotFoundException("Phiếu đổi hàng chưa chọn sản phẩm thay thế.");
    return { exchange, bankQr };
  }

  @Post("returns/:id/refunds")
  @RequireAdminPermissions("finance.manage")
  refund(@Param("id") id: string, @Req() request: AdminRequest, @Body() body: Record<string, any>) {
    return this.operations.recordRefund(id, request.adminIdentity, body);
  }

  @Post("orders/:orderId/refunds")
  @RequireAdminPermissions("finance.manage")
  preShipmentRefund(@Param("orderId") orderId: string, @Req() request: AdminRequest, @Body() body: Record<string, any>) {
    return this.operations.recordPreShipmentRefund(orderId, request.adminIdentity, body);
  }

  @Get("cod-reconciliations")
  @RequireAdminPermissions("finance.read")
  codReconciliations(@Query("limit") limit?: string) { return this.operations.listCodReconciliations(limit); }

  @Post("cod-reconciliations")
  @RequireAdminPermissions("finance.manage")
  createCodReconciliation(@Req() request: AdminRequest, @Body() body: Record<string, any>) {
    return this.operations.createCodReconciliation(request.adminIdentity, body);
  }

  @Post("cod-reconciliations/:id/reconcile")
  @RequireAdminPermissions("finance.manage")
  reconcileCod(@Param("id") id: string, @Req() request: AdminRequest, @Body() body: Record<string, any>) {
    return this.operations.reconcileCod(id, request.adminIdentity, body);
  }

  @Post("cod-reconciliations/:id/reverse")
  @RequireAdminPermissions("finance.manage")
  reverseCod(@Param("id") id: string, @Req() request: AdminRequest, @Body() body: Record<string, any>) {
    return this.operations.reverseCod(id, request.adminIdentity, body);
  }

  @Get("audit-logs")
  @RequireAdminPermissions("audit.read")
  auditLogs(@Query() query: Record<string, any>) { return this.operations.auditLogs(query); }
}
