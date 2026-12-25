import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";

test.skip(process.env.RUN_LOOK_E2E !== "1", "Requires isolated shop-the-look fixtures");
const url="/collections/shop-the-look-e2e";
const api="http://127.0.0.1:4400/api/v1";

test("10 products rotate in groups of four with one grid", async ({page})=>{
  await page.clock.install({time:new Date("2026-09-29T12:00:00Z")});
  await page.clock.pauseAt(new Date("2026-09-29T12:00:01Z"));
  await page.setViewportSize({width:1440,height:900});
  await page.goto(url);
  const look=page.locator(".collection-shop-look").first();
  const cards=look.locator(".product-card");
  await look.evaluate(el=>el.scrollIntoView({block:"center"}));
  await page.clock.runFor(500);
  await expect(cards).toHaveCount(4);
  await expect(cards.first()).toContainText("Sản phẩm phong cách 1");
  await page.clock.runFor(7500);
  await expect(cards.first()).toContainText("Sản phẩm phong cách 5");
  await page.clock.runFor(7500);
  await expect(cards.first()).toContainText("Sản phẩm phong cách 9");
  await expect(cards.nth(2)).toContainText("Sản phẩm phong cách 1");
  await page.clock.runFor(7500);
  await expect(cards.first()).toContainText("Sản phẩm phong cách 1");
  await expect(cards).toHaveCount(4);
});

test("responsive image fills the content column with compact rotation controls",async({page})=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto(url);
  for(const width of [320,375,768,1024,1440]) {
    await page.setViewportSize({width,height:900});
    for(const look of await page.locator(".collection-shop-look").all()) {
      await look.scrollIntoViewIfNeeded();
      await expect(look.locator(".product-card")).toHaveCount(4);
      const image=await look.locator(".collection-look-media").boundingBox();
      const content=await look.locator(".collection-look-content").boundingBox();
      expect(image && content).toBeTruthy();
      if(!image||!content)throw new Error("Missing layout");
      if(width>=768) expect(Math.abs(image.height-content.height)).toBeLessThanOrEqual(2);
      else expect(image.width).toBeLessThanOrEqual(width);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    }
  }
  const look=page.locator(".collection-shop-look").first();
  await expect(look.getByRole("button",{name:"Nhóm tiếp theo"})).toBeVisible();
  await expect(look.locator(".product-card").first()).toContainText("Sản phẩm phong cách 1");
  if(process.env.SAVE_EDITORIAL_SCREENSHOT==="1") {
    const dir=path.resolve("../../outputs/collection-studio-qa");await mkdir(dir,{recursive:true});
    for(const width of [390,1440]) {
      await page.setViewportSize({width,height:1000});
      await look.screenshot({path:path.join(dir,"editorial-shop-look-"+width+".png"),animations:"disabled",style:"header { visibility:hidden !important; }"});
    }
  }
  if(process.env.SAVE_LOOK_SCREENSHOT==="1") {
    const dir=path.resolve("../../outputs/collection-studio-qa");
    await mkdir(dir,{recursive:true});
    await look.screenshot({path:path.join(dir,"shop-the-look-20260929-desktop.png"),animations:"disabled",
      style:"header { visibility: hidden !important; }"});
  }
});

test("large pool fetches only the needed page and retains the group on failure",async({page})=>{
  await page.addInitScript(()=>{
    const timeout=window.setTimeout.bind(window);
    window.setTimeout=((handler:TimerHandler,delay?:number,...args:unknown[])=>
      timeout(handler,delay===7000?1200:delay,...args)) as typeof window.setTimeout;
  });
  await page.goto(url);
  const look=page.locator(".collection-shop-look").nth(1);
  let allowPage=false;
  const offsets:number[]=[];
  await page.route("**/api/collection-look",async route=>{
    const body=route.request().postDataJSON();
    offsets.push(body.offset);
    if(body.blockId.endsWith("0002") && body.offset===24 && !allowPage) {
      await route.fulfill({status:503,body:"Unavailable"});return;
    }
    await route.continue();
  });
  await look.locator(".collection-look-rotation").evaluate(el=>el.scrollIntoView({block:"center"}));
  for(let i=1;i<=5;i++) {
    await expect(look.locator(".product-card").first()).toContainText("Sản phẩm phong cách "+(i*4+1));
  }
  await expect(look.getByRole("button",{name:"Thử lại"})).toBeVisible();
  await expect(look.locator(".product-card").first()).toContainText("Sản phẩm phong cách 21");
  allowPage=true;
  await expect(look.locator(".product-card").first()).toContainText("Sản phẩm phong cách 25",{timeout:12000});
  expect(offsets.length).toBeGreaterThanOrEqual(2);
  expect(offsets.every(offset=>offset===24)).toBeTruthy();
});

test("preview permits rotation controls and blocks real product actions",async({page,request})=>{
  const login=await request.post(api+"/admin/auth/login",{data:{account:"admin@example.invalid",password:"e2e-test-only-password"}});
  const headers={Authorization:"Bearer "+(await login.json()).accessToken};
  const list=await request.get(api+"/admin/collections?search=shop-the-look-e2e",{headers});
  const row=(await list.json()).rows.find((r:{slug:string})=>r.slug==="shop-the-look-e2e");
  expect(row).toBeTruthy();
  const document=structuredClone(row.draft);
  document.layout.blocks[0].config.rotation.visibleCount=4;
  const response=await request.post(api+"/admin/collections/preview",{headers,data:{scope:row.id,document}});
  expect(response.ok()).toBeTruthy();
  const token=(await response.json()).token;
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/collections-preview/"+token);
  const look=page.locator(".collection-shop-look").first();
  await look.getByRole("button",{name:"Nhóm tiếp theo"}).click();
  await expect(look.locator(".product-card").first()).toContainText("Sản phẩm phong cách 5");
  await look.getByRole("button",{name:"Nhóm trước"}).click();
  await expect(look.locator(".product-card").first()).toContainText("Sản phẩm phong cách 1");
  const favorite=look.locator(".product-favorite-button").first();
  await favorite.click();
  await expect(favorite).toHaveAttribute("aria-pressed","false");
  await look.locator(".product-cart-button").first().click();
  await expect(look.locator(".product-cart-button").first()).toHaveAttribute("aria-pressed","false");
});

test("preview layouts handle empty, small and multi-page pools with each card count",async({page,request})=>{
  test.setTimeout(90_000);
  const login=await request.post(api+"/admin/auth/login",{data:{account:"admin@example.invalid",password:"e2e-test-only-password"}});
  const headers={Authorization:"Bearer "+(await login.json()).accessToken};
  const list=await request.get(api+"/admin/collections?search=shop-the-look-e2e",{headers});
  const row=(await list.json()).rows[0];
  await page.emulateMedia({reducedMotion:"reduce"});
  for(const [count,k] of [[0,6],[1,6],[2,6],[3,6],[4,6],[5,6],[6,6],[10,6],[12,3],[40,6],[100,6]]) {
    const document=structuredClone(row.draft);
    const block=document.layout.blocks[0];
    block.config.source={mode:"manual",productIds:document.membership.productIds.slice(0,count)};
    block.config.rotation={visibleCount:k,autoplay:true,intervalSec:7,transition:"fade",allProducts:false};
    const response=await request.post(api+"/admin/collections/preview",{headers,data:{scope:row.id,document}});
    expect(response.ok()).toBeTruthy();
    await page.goto("/collections-preview/"+(await response.json()).token);
    const look=page.locator(".collection-shop-look").first();
    await expect(look.locator(".product-card")).toHaveCount(Math.min(count,k));
    await expect(look.locator(".collection-look-controls")).toHaveCount(count>k?1:0);
  }
});

test("six-card shop layout responds to the actual preview width",async({page,request})=>{
  test.setTimeout(120_000);
  const login=await request.post(api+"/admin/auth/login",{data:{account:"admin@example.invalid",password:"e2e-test-only-password"}});
  const headers={Authorization:"Bearer "+(await login.json()).accessToken};
  const list=await request.get(api+"/admin/collections?search=shop-the-look-e2e",{headers});
  const row=(await list.json()).rows[0];
  await page.emulateMedia({reducedMotion:"reduce"});
  async function preview(count:number,width:"container"|"wide"|"full") {
    const document=structuredClone(row.draft);
    document.layout.blocks=document.layout.blocks.slice(0,1);
    const block=document.layout.blocks[0];
    block.appearance.width=width;
    block.config.rotation={...block.config.rotation,visibleCount:count,autoplay:false};
    const response=await request.post(api+"/admin/collections/preview",{headers,data:{scope:row.id,document}});
    expect(response.ok()).toBeTruthy();
    await page.goto("/collections-preview/"+(await response.json()).token);
    return page.locator(".collection-shop-look").first();
  }
  if(process.env.SAVE_LOOK_SIX_SCREENSHOT==="1") {
    await page.setViewportSize({width:1440,height:1000});
    const before=await preview(4,"wide");
    await page.addStyleTag({content:".collection-shop-look .collection-look-products { grid-template-columns:repeat(2,minmax(0,220px));justify-content:start;gap:12px 16px; }"});
    const dir=path.resolve("../../outputs/collection-studio-qa");await mkdir(dir,{recursive:true});
    await before.screenshot({path:path.join(dir,"shop-look-before-4.png"),animations:"disabled"});
    const after=await preview(6,"wide");
    await after.screenshot({path:path.join(dir,"shop-look-after-6.png"),animations:"disabled"});
  }
  for(const width of ["container","wide","full"] as const) {
    const look=await preview(6,width);
    for(const viewport of [375,768,1024,1440,1920]) {
      await page.setViewportSize({width:viewport,height:1000});
      const cards=look.locator(".product-card");
      await expect(cards).toHaveCount(6);
      const grid=await look.locator(".collection-look-products").evaluate(el=>{
        const css=getComputedStyle(el);
        return {columns:css.gridTemplateColumns.split(" ").length,tracks:css.gridTemplateColumns};
      });
      expect(grid.columns, width+" at "+viewport).toBe(viewport>=1440?3:2);
      const boxes=await Promise.all((await cards.all()).map(c=>c.boundingBox()));
      expect(boxes.every(b=>b && b.width<=301)).toBeTruthy();
      const image=await look.locator(".collection-look-media").boundingBox();
      const content=await look.locator(".collection-look-content").boundingBox();
      if(!image || !content) throw new Error("Missing layout");
      if(viewport>=768 && width!=="full" || viewport>=1024) expect(Math.abs(image.height-content.height)).toBeLessThanOrEqual(2);
      const overflow=await page.evaluate(()=>({
        width:innerWidth,scroll:document.documentElement.scrollWidth,
        elements:[...document.querySelectorAll("body *")].filter(el=>el.getBoundingClientRect().right>innerWidth+1)
          .slice(0,8).map(el=>({tag:el.tagName,cls:el.className,right:el.getBoundingClientRect().right}))
      }));
      // Fractional CSS pixels can round the document's scroll width up by one.
      expect(overflow.scroll,JSON.stringify({width,viewport,...overflow})).toBeLessThanOrEqual(viewport+1);
    }
  }
});

test("six-card rotation crosses a page boundary and recovers",async({page,request})=>{
  test.setTimeout(90_000);
  const login=await request.post(api+"/admin/auth/login",{data:{account:"admin@example.invalid",password:"e2e-test-only-password"}});
  const headers={Authorization:"Bearer "+(await login.json()).accessToken};
  const list=await request.get(api+"/admin/collections?search=shop-the-look-e2e",{headers});
  const row=(await list.json()).rows[0];
  const document=structuredClone(row.draft);
  document.layout.blocks=document.layout.blocks.slice(0,1);
  const block=document.layout.blocks[0];
  block.config.source={mode:"current-collection",sort:"curated",limit:40};
  block.config.rotation={...block.config.rotation,visibleCount:6,autoplay:true,intervalSec:5,transition:"fade",allProducts:true};
  const response=await request.post(api+"/admin/collections/preview",{headers,data:{scope:row.id,document}});
  expect(response.ok()).toBeTruthy();
  await page.addInitScript(()=>{
    const timeout=window.setTimeout.bind(window);
    window.setTimeout=((handler:TimerHandler,delay?:number,...args:unknown[])=>
      timeout(handler,delay===5000?700:delay,...args)) as typeof window.setTimeout;
  });
  let allow=false;
  await page.route("**/api/collection-look",async route=>{
    if(route.request().postDataJSON().offset===24 && !allow) {await route.fulfill({status:503});return;}
    await route.continue();
  });
  await page.goto("/collections-preview/"+(await response.json()).token);
  const look=page.locator(".collection-shop-look").first();
  await look.scrollIntoViewIfNeeded();
  await expect(look.locator(".product-card")).toHaveCount(6);
  await expect(look.getByRole("button",{name:"Thử lại"})).toBeVisible({timeout:30_000});
  await expect(look.locator(".product-card").first()).toContainText("Sản phẩm phong cách 19");
  allow=true;
  await expect(look.locator(".product-card").first()).toContainText("Sản phẩm phong cách 25",{timeout:20_000});
  await look.getByRole("button",{name:"Tạm dừng tự động"}).click();
  await look.getByRole("button",{name:"Nhóm trước"}).click();
  await expect(look.locator(".product-card").first()).toContainText("Sản phẩm phong cách 19");
  await look.getByRole("button",{name:"Tiếp tục tự động"}).click();
});

test("hover and touch pause rotation and resume after interaction",async({page})=>{
  await page.clock.install({time:new Date("2026-09-29T12:00:00Z")});
  await page.clock.pauseAt(new Date("2026-09-29T12:00:01Z"));
  await page.goto(url);
  const look=page.locator(".collection-shop-look").first();
  await look.evaluate(el=>el.scrollIntoView({block:"center"}));
  await page.clock.runFor(500);
  const rail=look.locator(".collection-look-rotation");
  const products=rail.locator(".collection-look-products");
  await products.locator(".product-card").first().hover({force:true});
  await page.clock.runFor(9000);
  await expect(look.locator(".product-card").first()).toContainText("Sản phẩm phong cách 1");
  await page.mouse.move(0,0);
  await page.clock.runFor(7500);
  await expect(look.locator(".product-card").first()).toContainText("Sản phẩm phong cách 5");
  await products.dispatchEvent("touchstart");
  await page.clock.runFor(9000);
  await expect(look.locator(".product-card").first()).toContainText("Sản phẩm phong cách 5");
  await products.dispatchEvent("touchend");
  await page.clock.runFor(3100);
  await expect(look.locator(".product-card").first()).toContainText("Sản phẩm phong cách 5");
  await page.clock.runFor(7300);
  await expect(look.locator(".product-card").first()).toContainText("Sản phẩm phong cách 9");
  await expect(look.getByRole("button",{name:"Nhóm tiếp theo"})).toBeVisible();
  await page.clock.runFor(7500);
  await expect(look.locator(".product-card").first()).toContainText("Sản phẩm phong cách 1");
});

test("keyboard focus, hidden documents and reduced motion suspend autoplay",async({page})=>{
  await page.clock.install({time:new Date("2026-09-29T12:00:00Z")});
  await page.clock.pauseAt(new Date("2026-09-29T12:00:01Z"));
  await page.goto(url);
  const look=page.locator(".collection-shop-look").first();
  await look.evaluate(el=>el.scrollIntoView({block:"center"}));
  await page.clock.runFor(500);
  const first=look.locator(".product-card").first();
  await page.keyboard.press("Tab");
  await look.locator(".product-favorite-button").first().focus();
  await page.clock.runFor(9000);
  await expect(first).toContainText("Sản phẩm phong cách 1");
  await page.evaluate(()=>{(document.activeElement as HTMLElement|null)?.blur();});
  await page.evaluate(()=>{
    Object.defineProperty(document,"hidden",{configurable:true,value:true});
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.runFor(9000);
  await expect(first).toContainText("Sản phẩm phong cách 1");
  await page.evaluate(()=>{
    Reflect.deleteProperty(document,"hidden");document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.runFor(7500);
  await expect(first).toContainText("Sản phẩm phong cách 5");
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.clock.runFor(9000);
  await expect(first).toContainText("Sản phẩm phong cách 5");
});
