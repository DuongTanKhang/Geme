import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";
test.skip(process.env.RUN_LOOK_E2E !== "1", "Requires isolated Collection Studio fixtures");
const url="/collections/collection-studio-e2e";
const api="http://127.0.0.1:4400/api/v1";
test("premium banners and independent shelf respond at desktop and mobile widths",async({page})=>{
  await page.emulateMedia({reducedMotion:"reduce"});await page.goto(url);
  const banners=page.locator(".collection-banner"),shelf=page.locator(".collection-feature-shelf");
  await expect(banners).toHaveCount(2);await expect(shelf.locator(".product-card")).toHaveCount(4);
  for(const width of [320,375,390,768,1024,1280,1440,1920]) {
    await page.setViewportSize({width,height:1000});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    const copy=await banners.first().locator(".collection-banner-copy").boundingBox();
    const media=await banners.first().locator(".collection-banner-media").boundingBox();
    if(!copy||!media)throw new Error("Missing banner");
    if(width>=768){expect(Math.abs(copy.height-media.height)).toBeLessThanOrEqual(2);expect(copy.width/(copy.width+media.width)).toBeCloseTo(.38,1);}
    else expect(media.y).toBeLessThan(copy.y);
    expect(await shelf.evaluate(el=>getComputedStyle(el).backgroundColor)).not.toBe("rgb(18, 63, 54)");
    if(process.env.SAVE_LOOK_SCREENSHOT==="1" && [390,1440].includes(width)){
      const dir=path.resolve("../../outputs/collection-studio-qa");await mkdir(dir,{recursive:true});
      await banners.first().screenshot({path:path.join(dir,"premium-banner-"+width+".png"),animations:"disabled"});
      await page.locator(".collection-feature").screenshot({path:path.join(dir,"premium-feature-"+width+".png"),animations:"disabled"});
    }
  }
});
test("40 products rotate through 10 groups without changing the banner",async({page})=>{
  await page.addInitScript(()=>{
    const timeout=window.setTimeout.bind(window);
    window.setTimeout=((handler:TimerHandler,delay?:number,...args:unknown[])=>timeout(handler,delay===7000?1200:delay,...args)) as typeof window.setTimeout;
  });
  await page.goto(url);
  const feature=page.locator(".collection-feature"),cards=feature.locator(".product-card"),seen=new Set<string>();
  await feature.locator(".collection-look-rotation").evaluate(el=>el.scrollIntoView({block:"center"}));await page.mouse.move(0,0);
  await expect.poll(async()=>{
    for(const card of await cards.all()) seen.add(await card.innerText());
    return seen.size;
  },{timeout:40000,intervals:[100,200,300]}).toBe(40);
  await expect(cards).toHaveCount(4);
  await expect(feature.locator(".collection-banner")).toContainText("The Green Edit");
  await expect(feature.locator(".collection-look-controls")).toHaveCount(0);
});
test("feature preview honors typed color and limits product groups",async({page,request})=>{
  const login=await request.post(api+"/admin/auth/login",{data:{account:"admin@example.invalid",password:"e2e-test-only-password"}});
  const headers={Authorization:"Bearer "+(await login.json()).accessToken};
  const list=await request.get(api+"/admin/collections?search=collection-studio-e2e",{headers});
  const row=(await list.json()).rows[0],document=structuredClone(row.draft),block=document.layout.blocks[1];
  block.appearance.customSurface={background:{mode:"solid",hex:"#622B32",opacity:100},textColor:"auto",ctaColor:"auto"};
  block.config.productSurface={background:{mode:"gradient",angle:135,stops:[{hex:"#FFFFFF",opacity:100,position:0},{hex:"#E4ECE5",opacity:50,position:100}]}};
  const response=await request.post(api+"/admin/collections/preview",{headers,data:{scope:row.id,document}});
  expect(response.ok()).toBeTruthy();await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/collections-preview/"+(await response.json()).token);
  const feature=page.locator(".collection-feature");
  await expect(feature.locator(".collection-banner")).toHaveCSS("background-color","rgb(98, 43, 50)");
  await expect(feature.locator(".collection-feature-shelf")).toHaveCSS("background-image",/linear-gradient/);
  await expect(feature.locator(".collection-look-controls")).toHaveCount(0);
  await expect(feature.locator(".product-card").first()).toContainText("Sản phẩm phong cách 1");
  await expect(feature.locator(".product-card")).toHaveCount(4);
});

test("feature uses the banner CTA without a duplicate collection link",async({page,request})=>{
  const login=await request.post(api+"/admin/auth/login",{data:{account:"admin@example.invalid",password:"e2e-test-only-password"}});
  const headers={Authorization:"Bearer "+(await login.json()).accessToken};
  const list=await request.get(api+"/admin/collections?search=collection-studio-e2e",{headers});
  const row=(await list.json()).rows[0],document=structuredClone(row.draft),block=document.layout.blocks[1];
  block.config.source={mode:"collection",collectionId:row.id,sort:"curated",limit:40};
  block.config.showViewAll=true;
  block.config.viewAllLabel="Xem trọn bộ sưu tập";
  block.config.cta={label:"Khám phá bộ sưu tập",target:{kind:"internal",href:"/collections"}};
  const response=await request.post(api+"/admin/collections/preview",{headers,data:{scope:row.id,document}});
  expect(response.ok()).toBeTruthy();
  await page.goto("/collections-preview/"+(await response.json()).token);
  const feature=page.locator(".collection-feature");
  await expect(feature.getByRole("link",{name:"Khám phá bộ sưu tập"})).toHaveAttribute("href","/collections");
  await expect(feature.getByRole("link",{name:"Xem trọn bộ sưu tập"})).toHaveCount(0);
  await expect(feature.locator(".product-card")).toHaveCount(4);
});
test("banner variants preserve media, long copy and CTA on narrow screens",async({page,request})=>{
  test.setTimeout(120_000);
  const login=await request.post(api+"/admin/auth/login",{data:{account:"admin@example.invalid",password:"e2e-test-only-password"}});
  const headers={Authorization:"Bearer "+(await login.json()).accessToken};
  const list=await request.get(api+"/admin/collections?search=collection-studio-e2e",{headers});
  const row=(await list.json()).rows[0];
  await page.emulateMedia({reducedMotion:"reduce"});
  for(const variant of ["image-right","image-left","full-image","centered"]) {
    const document=structuredClone(row.draft),c=document.layout.blocks[0].config;
    c.variant=variant;c.title="Khởi đầu mới với những sắc màu đá quý tự nhiên";
    c.texture={...c.media,alt:"Ảnh nền phụ"};
    c.cta={label:"Khám phá",target:{kind:"internal",href:"/collections"}};
    const response=await request.post(api+"/admin/collections/preview",{headers,data:{scope:row.id,document}});
    expect(response.ok()).toBeTruthy();await page.goto("/collections-preview/"+(await response.json()).token);
    const banner=page.locator(".collection-banner").first();
    await expect(banner.locator(".collection-media")).toHaveCount(2);
    await expect(banner.locator(".collection-cta")).toContainText("Khám phá");
    for(const width of [320,768,1024,1920]) {
      await page.setViewportSize({width,height:900});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
      const box=await banner.boundingBox(),cta=await banner.locator(".collection-cta").boundingBox();
      if(!box||!cta)throw new Error("Missing banner CTA");
      expect(cta.x).toBeGreaterThanOrEqual(box.x-1);
      expect(cta.x+cta.width).toBeLessThanOrEqual(box.x+box.width+1);
    }
  }
});
