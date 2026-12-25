// Run only against the dedicated PostgreSQL fixture at 127.0.0.1:55439/geme_e2e_ci.
// Build API first. Requires Playwright Chromium and RUN_POSTGRES_INTEGRATION_TESTS=1.
import { randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import assert from "node:assert/strict";
import { PrismaClient } from "../../geme-api/dist/generated/prisma/client.js";
import { createBlock, emptyDocument } from "../../geme-api/dist/collections/collection-contract.js";
const apiRequire=createRequire(new URL("../../geme-api/package.json",import.meta.url));
const storeRequire=createRequire(new URL("../package.json",import.meta.url));
const {PrismaPg}=apiRequire("@prisma/adapter-pg"),{hash}=apiRequire("bcryptjs"),{chromium}=storeRequire("@playwright/test");
const url=new URL(process.env.DATABASE_URL||"invalid:");
assert.ok(process.env.RUN_POSTGRES_INTEGRATION_TESTS==="1" && url.hostname==="127.0.0.1" && url.port==="55439" && url.pathname==="/geme_e2e_ci","Isolated database required");
const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})}), children=[];
const owner="11111111-1111-4111-8111-111111111111";
const media={desktopUrl:"/images/home/geme/01-hero-opal.webp",alt:"Ảnh thử nghiệm",fit:"cover",focusX:50,focusY:50,aspect:"landscape"};
const dir=new URL("../../../work/cta-qa/",import.meta.url);mkdirSync(dir,{recursive:true});
function launch(args,folder,env,name){const fd=openSync(new URL(name+".log",dir),"w");children.push(spawn(process.execPath,args,{cwd:new URL(folder,import.meta.url),env,stdio:["ignore",fd,fd],windowsHide:true}));}
async function ready(address){for(let i=0;i<180;i++){try{if((await fetch(address,{signal:AbortSignal.timeout(2000)})).ok)return;}catch{}await new Promise(r=>setTimeout(r,500));}throw Error("Not ready: "+address);}
let browser;
try {
  await db.siteSetting.upsert({where:{key:"storefront.visibility.collections"},update:{value:"public"},create:{key:"storefront.visibility.collections",value:"public"}});
  await db.adminUser.upsert({where:{id:owner},update:{},create:{id:owner,email:"cta-owner@example.invalid",displayName:"CTA Owner",role:"SUPER_ADMIN",passwordHash:await hash("test-only-password",10)}});
  const product=await db.product.upsert({where:{slug:"cta-qa"},update:{},create:{sku:"CTA-QA-"+randomUUID(),slug:"cta-qa",name:"Sản phẩm thử",kind:"JEWELRY",status:"ACTIVE",price:100000,stock:5}});
  const target=emptyDocument();Object.assign(target,{name:"Khởi đầu mới",slug:"khoi-dau-moi"});
  const heading=createBlock("page-heading",randomUUID());heading.config.title=target.name;target.layout.blocks=[heading];
  const tr=await db.collection.upsert({where:{slug:target.slug},update:{status:"DRAFT",publishedVersion:null,publishedAt:null,revisions:{deleteMany:{}}},create:{slug:target.slug,draft:target,status:"DRAFT"}});
  const source=emptyDocument();Object.assign(source,{name:"CTA kiểm thử",slug:"cta-kiem-thu"});
  source.layout.blocks=["image-right","image-left","full-image","centered"].map((variant,i)=>{
    const b=createBlock(i===1?"collection-feature":"collection-banner",randomUUID());
    Object.assign(b.config,{title:i===0?"Khởi đầu mới":"Banner "+variant,description:"THE TẾT EDIT",media,variant,
      cta:i===1?{label:"Xem sản phẩm",target:{kind:"product",id:product.id}}:
        i===2?{label:"Xem danh sách",target:{kind:"internal",href:"/collections"}}:
        {label:"Khám phá sắc xuân",target:{kind:"collection",id:tr.id}}});
    if(i===1)b.config.showProducts=false;
    if(i===3)b.appearance.customSurface={background:{mode:"solid",hex:"#123F36",opacity:100}};
    return b;
  });
  const sr=await db.collection.upsert({where:{slug:source.slug},update:{draft:source,draftVersion:1,status:"PUBLISHED",publishedVersion:1,revisions:{deleteMany:{},create:{version:1,snapshot:source}}},create:{slug:source.slug,draft:source,status:"PUBLISHED",publishedVersion:1,publishedAt:new Date(),revisions:{create:{version:1,snapshot:source}}}});
  const env={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,HOME:process.env.HOME,
    DATABASE_URL:url.href,RUN_POSTGRES_INTEGRATION_TESTS:"1",ADMIN_AUTH_JWT_SECRET:randomBytes(32).toString("hex"),
    GEME_SITE_URL:"https://geme.vn",GEME_API_BASE_URL:"http://127.0.0.1:4417/api/v1",NEXT_PUBLIC_API_BASE_URL:"/api/v1",
    GEME_PRIVATE_PREVIEW_FEATURES:"",GEME_PRIVATE_PREVIEW_OWNER_IDS:owner,
    GEME_PRIVATE_PREVIEW_ADMIN_ORIGINS:"http://localhost:3413",GEME_PRIVATE_PREVIEW_STOREFRONT_ORIGIN:"http://localhost:3411",
    COLLECTION_PREVIEW_FRAME_ORIGINS:"http://localhost:3413"};
  launch(["--import","tsx","dist/main.js"],"../../geme-api/",{...env,NODE_ENV:"test",PORT:"4417"},"api");
  await ready("http://127.0.0.1:4417/api/v1/health/ready");
  launch(["node_modules/next/dist/bin/next","dev","--hostname","127.0.0.1","--port","3411"],"../",{...env,NODE_ENV:"development",NEXT_DIST_DIR:".next-cta-qa"},"store");
  launch(["node_modules/next/dist/bin/next","dev","--hostname","127.0.0.1","--port","3413"],"../../geme-admin/",{...env,NODE_ENV:"development",NEXT_DIST_DIR:".next-cta-qa",NEXT_PUBLIC_GEME_STOREFRONT_URL:"http://localhost:3411"},"admin");
  await ready("http://localhost:3411/collections/cta-kiem-thu");await ready("http://localhost:3413/login");
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();
  const address="http://localhost:3411/collections/cta-kiem-thu";
  await page.goto(address);const banners=page.locator(".collection-banner");
  await banners.first().waitFor();assert.equal(await banners.first().locator("a.collection-cta").count(),0);
  await banners.first().screenshot({path:fileURLToPath(new URL("before-draft-target.png",dir))});
  const admin=await context.newPage();await admin.goto("http://localhost:3413/login");
  await admin.getByLabel("Tài khoản hoặc email").fill("cta-owner@example.invalid");
  await admin.getByLabel("Mật khẩu").fill("test-only-password");
  await admin.getByRole("button",{name:"Đăng nhập",exact:true}).click();
  await admin.waitForURL("http://localhost:3413/");
  await admin.getByRole("button",{name:"Sản phẩm",exact:true}).first().click();
  await admin.getByRole("button",{name:"Collection Studio",exact:true}).click();
  await admin.locator(".cs-table-row").filter({hasText:"CTA kiểm thử"}).getByRole("button",{name:"Chỉnh sửa"}).click();
  await admin.getByRole("button",{name:"Bố cục chi tiết"}).click();
  await admin.getByText("Bộ sưu tập đích chưa được đăng hoặc đang ẩn nên nút chưa thể hiển thị trên Storefront.").waitFor();
  const frame=admin.frameLocator('iframe[title="Xem trước Storefront"]');
  await frame.getByText("Nút liên kết chưa hiển thị.",{exact:false}).first().waitFor({timeout:60000});
  await db.collection.update({where:{id:tr.id},data:{status:"PUBLISHED",publishedVersion:1,publishedAt:new Date(),revisions:{create:{version:1,snapshot:target}}}});
  await page.goto(address);
  assert.equal(await banners.count(),4);
  assert.equal(await banners.nth(0).locator(".collection-banner-copy a").getAttribute("href"),"/collections/khoi-dau-moi");
  assert.equal(await banners.nth(1).locator(".collection-banner-copy a").getAttribute("href"),"/san-pham/cta-qa");
  assert.equal(await banners.nth(2).locator(".collection-banner-copy a").getAttribute("href"),"/collections");
  assert.equal(await banners.nth(3).locator(".collection-banner-copy a").getAttribute("href"),"/collections/khoi-dau-moi");
  await banners.first().screenshot({path:fileURLToPath(new URL("after-published-target.png",dir))});
  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await mobile.goto(address);assert.equal(await mobile.locator(".collection-banner-copy a.collection-cta").count(),4);
  await mobile.locator(".collection-banner").first().screenshot({path:fileURLToPath(new URL("after-mobile.png",dir))});
  const kind=admin.getByLabel("Loại khối");await kind.selectOption("collection-feature");await kind.selectOption("collection-banner");
  assert.equal(await admin.getByLabel("Nhãn nút").inputValue(),"Khám phá sắc xuân");
  await admin.getByLabel("Nhãn nút").fill("Khám phá mới");
  const savedResponse=admin.waitForResponse(r=>r.request().method()==="PUT" && r.url().endsWith("/collections/"+sr.id));
  await admin.getByRole("button",{name:"Lưu nháp"}).click();
  const saved=await savedResponse;assert.ok(saved.ok(),await saved.text());
  const savedRow=await saved.json();assert.equal(savedRow.draft.layout.blocks[0].config.cta.label,"Khám phá mới");
  await admin.getByRole("button",{name:"Đăng thay đổi"}).waitFor();
  await admin.waitForFunction(()=>!document.body.innerText.includes("Chưa lưu thay đổi"));
  admin.on("dialog",d=>d.accept());
  const publishedResponse=admin.waitForResponse(r=>r.request().method()==="POST" && r.url().endsWith("/collections/"+sr.id+"/publish"));
  await admin.getByRole("button",{name:"Đăng thay đổi"}).click();
  const published=await publishedResponse;assert.ok(published.ok(),await published.text());
  await page.goto(address);
  assert.equal(await banners.first().locator("a.collection-cta").textContent(),"Khám phá mới →");
  await admin.getByRole("button",{name:"← Collection Studio"}).click();
  const visibility=admin.getByLabel("Chế độ hiển thị");await visibility.waitFor();
  await visibility.selectOption("private");await admin.getByRole("button",{name:"Lưu hiển thị"}).click();
  await admin.getByText("Đã lưu chế độ Riêng tư.").waitFor();
  const guest=await browser.newContext(),visitor=await guest.newPage();
  assert.equal((await visitor.goto(address)).status(),404);
  assert.equal((await fetch("http://127.0.0.1:4417/api/v1/collections/public/cta-kiem-thu")).status,404);
  await admin.getByRole("button",{name:"Mở xem trước riêng tư"}).click();
  const [privatePage]=await Promise.all([context.waitForEvent("page"),admin.getByRole("button",{name:"Mở trang"}).click()]);
  await privatePage.waitForURL("http://localhost:3411/collections");
  await privatePage.goto(address);
  await privatePage.locator(".collection-banner-copy a.collection-cta").first().click();
  await privatePage.waitForURL("http://localhost:3411/collections/khoi-dau-moi");
  assert.equal((await visitor.goto("http://localhost:3411/collections/khoi-dau-moi")).status(),404);
  await guest.close();
  console.log("PASS: draft warning, iframe preview, four variants, all target types, mobile, switch, save, publish and private owner/guest navigation");
} finally {await browser?.close();for(const p of children)p.kill();await db.$disconnect();}
