import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";

test.skip(process.env.RUN_LOOK_E2E !== "1", "Requires isolated Collection Studio fixtures");
const api="http://127.0.0.1:4400/api/v1";
async function fixture(request:APIRequestContext) {
  const login=await request.post(api+"/admin/auth/login",{data:{account:"admin@example.invalid",password:"e2e-test-only-password"}});
  expect(login.ok()).toBeTruthy();
  const headers={Authorization:"Bearer "+(await login.json()).accessToken};
  const list=await request.get(api+"/admin/collections?search=collection-studio-e2e",{headers});
  const row=(await list.json()).rows.find((r:{slug:string})=>r.slug==="collection-studio-e2e");
  return {row,headers};
}
async function preview(request:APIRequestContext, f:Awaited<ReturnType<typeof fixture>>, document:unknown) {
  const response=await request.post(api+"/admin/collections/preview",{headers:f.headers,data:{scope:f.row.id,document}});
  expect(response.ok(),await response.text()).toBeTruthy();
  return "/collections-preview/"+(await response.json()).token;
}
async function screenshot(locator:ReturnType<import("@playwright/test").Page["locator"]>,name:string) {
  if(process.env.SAVE_EDITORIAL_SCREENSHOT!=="1") return;
  const dir=path.resolve("../../outputs/collection-studio-qa");await mkdir(dir,{recursive:true});
  await locator.screenshot({path:path.join(dir,"editorial-"+name+".png"),animations:"disabled",style:"header { visibility:hidden !important; }"});
}

test("feature card sizes and responsive columns for empty through large pools",async({page,request})=>{
  test.setTimeout(180_000);
  const f=await fixture(request);
  await page.emulateMedia({reducedMotion:"reduce"});
  for(const count of [0,1,2,3,4,10,40]) {
    const d=structuredClone(f.row.draft), feature=d.layout.blocks[1];
    feature.config.source={mode:"manual",productIds:d.membership.productIds.slice(0,count)};
    feature.config.rotation={visibleCount:4,autoplay:false,intervalSec:7,transition:"fade",allProducts:false};
    d.layout.blocks=[feature];
    await page.goto(await preview(request,f,d));
    const shelf=page.locator(".collection-feature-shelf"),cards=shelf.locator(".product-card");
    await expect(cards).toHaveCount(Math.min(count,4));
    if(count>0) {
      await expect(cards.first().locator(".product-name")).toContainText("tên dài");
      await expect(cards.first().locator(".store-product-prices del")).toBeVisible();
    }
    for(const width of [320,375,390,768,1024,1280,1440,1920]) {
      await page.setViewportSize({width,height:900});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
      await expect(page.locator(".collection-section")).toHaveCSS("padding-top",width<768?"16px":"24px");
      const boxes=(await Promise.all((await cards.all()).map(c=>c.boundingBox()))).filter(b=>b!==null);
      for(const b of boxes) expect(b.width).toBeLessThanOrEqual(width<768 && count===1?280.5:330.5);
      if(count>=4 && width>=1024) expect(boxes.every(b=>Math.abs(b.y-boxes[0].y)<2)).toBeTruthy();
      if(count>=4 && width<768) {expect(boxes[2].y).toBeGreaterThan(boxes[0].y);expect(boxes[3].y).toBeGreaterThan(boxes[1].y);}
      if(count===2 && width===1440) await screenshot(page.locator(".collection-feature"),"feature-two-1440");
      if(count===4 && [390,1440].includes(width)) await screenshot(page.locator(".collection-feature"),"feature-"+width);
    }
  }
});

test("public sections omit unavailable references while preview keeps warnings",async({page,request})=>{
  await page.goto("/collections/editorial-layout-e2e");
  await expect(page.getByText("Tiêu đề không được xuất hiện")).toHaveCount(0);
  await expect(page.getByText("Sản phẩm rỗng không xuất hiện")).toHaveCount(0);
  await expect(page.locator(".collection-tile")).toHaveCount(1);
  await expect(page.getByText("Banner không có sản phẩm")).toBeVisible();
  await expect(page.locator(".collection-feature-shelf")).toHaveCount(0);
  const f=await fixture(request),d=structuredClone(f.row.draft);
  const hiddenList=await request.get(api+"/admin/collections?search=bo-suu-tap-an-e2e",{headers:f.headers});
  const hidden=(await hiddenList.json()).rows.find((r:{slug:string})=>r.slug==="bo-suu-tap-an-e2e");
  expect(hidden).toBeTruthy();
  const grid={...structuredClone(d.layout.blocks[0]),id:randomUUID(),type:"collection-grid",config:{
    title:"Bộ sưu tập chưa xuất bản",collectionIds:[hidden.id],desktop:4,mobile:2,variant:"grid",showName:true,showDescription:true,showCount:false,showArrow:true}};
  d.layout.blocks=[grid];await page.goto(await preview(request,f,d));
  await expect(page.getByRole("status")).toContainText("Chưa có bộ sưu tập nào đủ điều kiện hiển thị");
  await expect(page.locator('[data-collection-block="'+grid.id+'"]')).toBeVisible();
  const feature=structuredClone(f.row.draft.layout.blocks[1]);
  feature.config.source={mode:"manual",productIds:[]};d.layout.blocks=[feature];
  await page.goto(await preview(request,f,d));
  await expect(page.locator(".collection-feature .collection-banner")).toBeVisible();
  await expect(page.locator(".collection-feature-shelf")).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("Chưa có sản phẩm nào đủ điều kiện hiển thị");
});

test("manual navigation and persistent pause work with reduced motion",async({page})=>{
  await page.emulateMedia({reducedMotion:"reduce"});await page.goto("/collections/collection-studio-e2e");
  const feature=page.locator(".collection-feature"),controls=feature.locator(".collection-look-controls");
  await controls.getByRole("button",{name:"Nhóm tiếp theo"}).click();
  await expect(feature.locator(".product-card").first()).toContainText("Sản phẩm phong cách 5");
  await expect(controls).toContainText("02 / 10");
  await controls.getByRole("button",{name:"Nhóm trước"}).click();
  await controls.getByRole("button",{name:"Tạm dừng tự động"}).click();
  await expect(controls.getByRole("button",{name:"Tiếp tục tự động"})).toHaveAttribute("aria-pressed","true");
  await page.mouse.move(0,0);
  await expect(controls.getByRole("button",{name:"Tiếp tục tự động"})).toBeVisible();
  await controls.getByRole("button",{name:"Tiếp tục tự động"}).click();
  await expect(controls.getByRole("button",{name:"Tạm dừng tự động"})).toHaveAttribute("aria-pressed","false");
});

test("banner heights, variants and product image ratios honor preview settings",async({page,request})=>{
  test.setTimeout(180_000);
  const f=await fixture(request),d=structuredClone(f.row.draft);
  const banner=d.layout.blocks[0],feature=d.layout.blocks[1];
  const banners=[];
  for(const variant of ["image-right","image-left","full-image","centered"]) for(const bannerHeight of ["auto","compact","standard","tall"]) {
    const b=structuredClone(banner);b.id=randomUUID();b.config={...b.config,variant,bannerHeight,
      cta:{label:"Khám phá",target:{kind:"internal",href:"/collections"}},
      media:{...b.config.media,fit:bannerHeight==="compact"?"contain":"cover",focusX:30,focusY:65}};
    banners.push(b);
  }
  const products=[...(["product-grid","product-rail"] as const)].flatMap(type=>["square","portrait","landscape"].map(aspect=>({
    id:randomUUID(),type,enabled:true,visibility:"all",appearance:structuredClone(feature.appearance),
    config:{title:aspect,source:{mode:"manual",productIds:d.membership.productIds.slice(0,4)},
      grid:{desktop:4,tablet:3,mobile:2,aspect},limit:4,inStock:false,showPrice:true,showWishlist:true,showQuickAdd:true,showViewAll:false}
  })));
  d.layout.blocks=[...banners,...products];
  await page.emulateMedia({reducedMotion:"reduce"});await page.goto(await preview(request,f,d));
  await page.setViewportSize({width:1440,height:900});
  await expect(page.locator(".collection-banner")).toHaveCount(16);
  for(let i=0;i<16;i++) {
    const b=page.locator(".collection-banner").nth(i);
    await expect(b.locator(".collection-cta")).toContainText("Khám phá");
    await expect(b).toHaveAttribute("data-banner-height",["auto","compact","standard","tall"][i%4]);
    if(i%4===1) await expect(b.locator(".collection-media img")).toHaveCSS("object-fit","contain");
  }
  for(let i=0;i<6;i++) {
    const photo=page.locator(".collection-section").nth(16+i).locator(".product-photo").first();
    const box=await photo.boundingBox();if(!box)throw new Error("Missing product photo");
    const expected=[1,3/4,4/3][i%3];expect(box.width/box.height).toBeCloseTo(expected,1);
  }
  await page.setViewportSize({width:375,height:900});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});

test("shop looks preserve hotspot coordinates after resizing on both sides",async({page,request})=>{
  test.setTimeout(180_000);
  const f=await fixture(request);
  const list=await request.get(api+"/admin/collections?search=shop-the-look-e2e",{headers:f.headers});
  const row=(await list.json()).rows[0],d=structuredClone(row.draft),base=d.layout.blocks[0];
  d.layout.blocks=[];
  for(const side of ["left","right"]) for(const slots of [1,2,3,4]) {
    const b=structuredClone(base);b.id=randomUUID();delete b.anchor;
    b.config.side=side;b.config.title="Tiêu đề dài cho khối ảnh phong cách và sản phẩm ".repeat(3);
    b.config.media={...b.config.media,fit:slots%2?"cover":"contain",focusX:30,focusY:70};
    b.config.hotspots=b.config.hotspots.map((spot:{productId:string})=>({...spot,x:30,y:70}));
    b.config.rotation={visibleCount:slots,autoplay:false,intervalSec:7,transition:"none",allProducts:false};
    d.layout.blocks.push(b);
  }
  const response=await request.post(api+"/admin/collections/preview",{headers:f.headers,data:{scope:row.id,document:d}});
  expect(response.ok(),await response.text()).toBeTruthy();
  await page.emulateMedia({reducedMotion:"reduce"});await page.goto("/collections-preview/"+(await response.json()).token);
  for(const width of [375,768,1440]) {
    await page.setViewportSize({width,height:1000});
    for(const look of await page.locator(".collection-shop-look").all()) {
      const media=look.locator(".collection-look-media");await media.scrollIntoViewIfNeeded();
      await expect(media.locator(".collection-hotspot")).toBeVisible();
      const error=await media.evaluate(el=>{
        const img=el.querySelector("img")!,spot=el.querySelector<HTMLElement>(".collection-hotspot")!;
        const box=el.getBoundingClientRect(),s=spot.getBoundingClientRect(),style=getComputedStyle(img);
        const scale=(style.objectFit==="contain"?Math.min:Math.max)(box.width/img.naturalWidth,box.height/img.naturalHeight);
        const [fx,fy]=style.objectPosition.split(" ").map(parseFloat);
        const w=img.naturalWidth*scale,h=img.naturalHeight*scale;
        return Math.hypot(s.x+s.width/2-box.x-((box.width-w)*fx/100+w*.3),s.y+s.height/2-box.y-((box.height-h)*fy/100+h*.7));
      });
      expect(error).toBeLessThan(2);
      if(width===375) {
        const image=await media.boundingBox(),content=await look.locator(".collection-look-content").boundingBox();
        expect(image!.y).toBeLessThan(content!.y);
      }
    }
  }
});
