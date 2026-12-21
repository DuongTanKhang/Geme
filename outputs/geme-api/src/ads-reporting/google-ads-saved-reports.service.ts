import { BadRequestException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service.js";
import { AdminPermissionService } from "../admin-auth/admin-permissions.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { GoogleAdsApiService } from "./google-ads-api.service.js";

const dimensions: Record<string,string> = {
  campaign:"campaign.id, campaign.name", daily:"segments.date, campaign.id, campaign.name",
  channel:"segments.ad_network_type, campaign.id, campaign.name",
  landing:"landing_page_view.unexpanded_final_url, campaign.id, campaign.name",
};
const metrics = "metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value";
export function reportQuery(type:string) {
  if (!Object.hasOwn(dimensions,type)) throw new BadRequestException("Loại báo cáo không hợp lệ.");
  return `SELECT ${dimensions[type]}, ${metrics} FROM ${type==="landing"?"landing_page_view":"campaign"} WHERE segments.date DURING LAST_7_DAYS LIMIT 5000`;
}
export function reportTotals(rows: any[], metric: string|null, threshold: number|null) {
  const sum=(key:string)=>rows.reduce((n,r)=>n+Number(r.metrics?.[key]||0),0);
  const impressions=sum("impressions"), clicks=sum("clicks"), cost=sum("costMicros")/1e6, conversions=sum("conversions");
  const ctr=impressions>0?clicks/impressions*100:null;
  const value=!rows.length?null:metric==="CTR"?ctr:metric==="COST"?cost:metric==="CLICKS"?clicks:metric==="CONVERSIONS"?conversions:null;
  return {impressions,clicks,cost,conversions,conversionValue:sum("conversionsValue"),ctr,alertValue:value,triggered:metric && value!=null && threshold!=null ? value>=threshold : null};
}
@Injectable()
export class GoogleAdsSavedReportsService implements OnModuleInit, OnModuleDestroy {
  private timer?:NodeJS.Timeout;
  private running=false;
  constructor(private prisma:PrismaService, private ads:GoogleAdsApiService, private permissions:AdminPermissionService) {}
  onModuleInit() { this.timer=setInterval(()=>void this.tick().catch(()=>{}),60000); this.timer.unref(); }
  onModuleDestroy() { if(this.timer) clearInterval(this.timer); }
  async list(actor:AdminIdentity,customerId:string) {
    const reports=await this.prisma.googleAdsSavedReport.findMany({where:{ownerId:actor.id,customerId},include:{runs:{orderBy:{createdAt:"desc"},take:5}},orderBy:{createdAt:"desc"}});
    return reports.map(r=>({...r,runs:r.runs.map(run=>({...run,result:run.result && typeof run.result==="object" && !Array.isArray(run.result)?{totals:run.result.totals,period:run.result.period}:null}))}));
  }
  async download(actor:AdminIdentity,reportId:string,runId:string) {
    if(!/^[0-9a-f-]{36}$/i.test(reportId)||!/^[0-9a-f-]{36}$/i.test(runId)) throw new NotFoundException();
    const run=await this.prisma.googleAdsReportRun.findFirst({where:{id:runId,reportId,report:{ownerId:actor.id}}});
    if(!run) throw new NotFoundException();
    return run.result;
  }
  async create(actor:AdminIdentity, body:any) {
    const name=typeof body?.name==="string"?body.name.trim():"";
    const customerId=String(body?.customerId||"");
    if (!name || name.length>120 || !/^\d{10}$/.test(customerId) || !Object.hasOwn(dimensions,body?.reportType) ||
      ![60,1440].includes(body?.intervalMinutes) || (body.metric!=null && (!["CTR","COST","CLICKS","CONVERSIONS"].includes(body.metric) || typeof body.threshold!=="number" || !Number.isFinite(body.threshold) || body.threshold<0)))
      throw new BadRequestException("Thông tin báo cáo hoặc ngưỡng chưa hợp lệ.");
    // The same account allowlist used by the reporting API is checked before storing a schedule.
    await this.ads.query({customerId,query:"SELECT customer.id FROM customer LIMIT 1"},actor);
    if(await this.prisma.googleAdsSavedReport.count({where:{ownerId:actor.id}})>=20) throw new BadRequestException("Mỗi tài khoản được lưu tối đa 20 lịch.");
    return this.prisma.googleAdsSavedReport.create({data:{ownerId:actor.id,customerId,name,reportType:body.reportType,metric:body.metric||null,threshold:body.metric?body.threshold:null,intervalMinutes:body.intervalMinutes}});
  }
  async update(actor:AdminIdentity,id:string,enabled:boolean) {
    if(typeof enabled!=="boolean") throw new BadRequestException("Trạng thái không hợp lệ.");
    const found=await this.prisma.googleAdsSavedReport.updateMany({where:{id,ownerId:actor.id},data:{enabled,...(enabled?{nextRunAt:new Date()}:{})}});
    if(!found.count) throw new NotFoundException();
    return {updated:true};
  }
  async runNow(actor:AdminIdentity,id:string) {
    const found=await this.prisma.googleAdsSavedReport.findFirst({where:{id,ownerId:actor.id}});
    if(!found) throw new NotFoundException();
    return this.run(id,true);
  }
  async tick() {
    if(this.running) return;
    this.running=true;
    try {
      const due=await this.prisma.googleAdsSavedReport.findMany({where:{enabled:true,nextRunAt:{lte:new Date()}},select:{id:true},take:20});
      for(const r of due) await this.run(r.id,false).catch(()=>{});
    } finally { this.running=false; }
  }
  private async run(id:string,manual:boolean) {
    const now=new Date(), token=randomUUID();
    const claim=await this.prisma.googleAdsSavedReport.updateMany({where:{id,...(manual?{}:{enabled:true,nextRunAt:{lte:now}}),OR:[{leaseUntil:null},{leaseUntil:{lte:now}}]},data:{leaseToken:token,leaseUntil:new Date(now.getTime()+15*60000)}});
    if(!claim.count) throw new BadRequestException("Báo cáo đang được xử lý.");
    const rule=await this.prisma.googleAdsSavedReport.findFirstOrThrow({where:{id,leaseToken:token}});
    let status="ERROR", error:string|null=null, result:any=null;
    try {
      const owner=await this.prisma.adminUser.findUnique({where:{id:rule.ownerId},select:{id:true,email:true,displayName:true,role:true,isActive:true}});
      if(!owner?.isActive) throw new Error("Tài khoản tạo báo cáo đã bị khóa.");
      await this.permissions.assertPermissions(owner,["marketing.read"]);
      const rows:any[]=[]; let pageToken=""; const seen=new Set<string>();
      do {
        const response=await this.ads.query({customerId:rule.customerId,query:reportQuery(rule.reportType),pageToken},owner);
        rows.push(...(Array.isArray(response.results)?response.results:[]));
        pageToken=response.nextPageToken||"";
        if(pageToken && seen.has(pageToken)) throw new Error("Google trả con trỏ bị lặp.");
        if(pageToken) seen.add(pageToken);
      } while(pageToken && rows.length<5000);
      if(pageToken || rows.length>=5000) throw new Error("Dữ liệu chạm giới hạn 5.000 dòng. Không tính cảnh báo trên dữ liệu có thể thiếu.");
      result={rows,totals:reportTotals(rows,rule.metric,rule.threshold),period:"LAST_7_DAYS"};
      status=!rows.length || (rule.metric && result.totals.alertValue==null)?"NO_DATA":rule.metric && result.totals.triggered?"ALERT":"OK";
    } catch(e) { error=e instanceof Error && /^(Tài khoản|Dữ liệu|Google trả)/.test(e.message)?e.message:"Không tải được báo cáo Google Ads. Kiểm tra kết nối và quyền truy cập."; }
    await this.prisma.$transaction([
      this.prisma.googleAdsReportRun.create({data:{reportId:id,status,result:result??undefined,error}}),
      this.prisma.googleAdsSavedReport.updateMany({where:{id,leaseToken:token},data:{leaseToken:null,leaseUntil:null,nextRunAt:new Date(Date.now()+rule.intervalMinutes*60000)}})
    ]);
    const old=await this.prisma.googleAdsReportRun.findMany({where:{reportId:id},orderBy:{createdAt:"desc"},skip:30,select:{id:true}});
    if(old.length) await this.prisma.googleAdsReportRun.deleteMany({where:{id:{in:old.map(r=>r.id)}}});
    return {status,error};
  }
}

