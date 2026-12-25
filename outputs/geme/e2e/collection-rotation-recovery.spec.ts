import { expect, test } from "@playwright/test";

test.skip(process.env.RUN_LOOK_E2E !== "1", "Requires isolated Collection Studio fixtures");
const api="http://127.0.0.1:4400/api/v1";

for (const variant of ["feature","look"] as const) {
  test(variant+" completes three cycles and recovers from a failed page without a click",async({page,request})=>{
    test.setTimeout(120_000);
    const login=await request.post(api+"/admin/auth/login",{data:{account:"admin@example.invalid",password:"e2e-test-only-password"}});
    const headers={Authorization:"Bearer "+(await login.json()).accessToken};
    const slug=variant==="feature"?"collection-studio-e2e":"shop-the-look-e2e";
    const list=await request.get(api+"/admin/collections?search="+slug,{headers});
    const row=(await list.json()).rows.find((r:{slug:string})=>r.slug===slug);
    const document=structuredClone(row.draft);
    const block=document.layout.blocks.find((b:{type:string})=>b.type===(variant==="feature"?"collection-feature":"shop-the-look"));
    block.config.source={mode:"manual",productIds:document.membership.productIds.slice(0,40)};
    block.config.rotation={visibleCount:4,autoplay:true,intervalSec:7,transition:"fade",allProducts:false};
    const preview=await request.post(api+"/admin/collections/preview",{headers,data:{scope:row.id,document}});
    expect(preview.ok()).toBeTruthy();
    await page.addInitScript(()=>{
      const timeout=window.setTimeout.bind(window);
      window.setTimeout=((fn:TimerHandler,delay?:number,...args:unknown[])=>
        timeout(fn,delay===7000?500:delay===2000?250:delay,...args)) as typeof window.setTimeout;
    });
    let attempts=0;
    await page.route("**/api/collection-look",async route=>{
      const body=route.request().postDataJSON();
      if(body.blockId===block.id && body.offset===24 && ++attempts<=2) {
        await route.fulfill({status:500,body:"Temporary failure"});return;
      }
      await route.continue();
    });
    await page.goto("/collections-preview/"+(await preview.json()).token);
    const rail=page.locator('[data-collection-block="'+block.id+'"] .collection-look-rotation');
    const cards=rail.locator(".product-card");
    await rail.evaluate(el=>el.scrollIntoView({block:"center"}));
    await page.mouse.move(0,0);
    for(let step=0;step<=30;step++) {
      if(variant==="feature") {
        await expect(rail.locator(".collection-look-controls").first()).toContainText(String(step%10+1).padStart(2,"0")+" / 10",{timeout:12000});
      } else {
        await expect(rail.locator(".collection-look-controls")).toHaveCount(0);
        await expect(rail.locator(".product-card").first().locator("a[href]").first())
          .toHaveAttribute("href","/san-pham/look-e2e-"+(((step+1)%10)*4),{timeout:12000});
      }
      await expect(cards).toHaveCount(4);
      await expect(cards.first().locator("a[href]")).toHaveCount(2);
      if(variant==="feature") await expect(cards.first().locator("a[href]").first()).toHaveAttribute("href","/san-pham/look-e2e-"+((step%10)*4));
    }
    expect(attempts).toBeGreaterThanOrEqual(3);
  });
}

test("clock advances all 40 feature products for three full cycles",async({page,request})=>{
  test.setTimeout(90_000);
  const login=await request.post(api+"/admin/auth/login",{data:{account:"admin@example.invalid",password:"e2e-test-only-password"}});
  const headers={Authorization:"Bearer "+(await login.json()).accessToken};
  const list=await request.get(api+"/admin/collections?search=collection-studio-e2e",{headers});
  const row=(await list.json()).rows[0], document=structuredClone(row.draft);
  const block=document.layout.blocks.find((b:{type:string})=>b.type==="collection-feature");
  block.config.rotation={visibleCount:4,autoplay:true,intervalSec:7,transition:"none",allProducts:false};
  const preview=await request.post(api+"/admin/collections/preview",{headers,data:{scope:row.id,document}});
  expect(preview.ok()).toBeTruthy();
  await page.clock.install({time:new Date("2026-09-29T12:00:00Z")});
  await page.clock.pauseAt(new Date("2026-09-29T12:00:01Z"));
  const pageLoaded=page.waitForResponse(r=>r.url().includes("/api/collection-look") && r.ok());
  await page.goto("/collections-preview/"+(await preview.json()).token);
  const rail=page.locator('[data-collection-block="'+block.id+'"] .collection-look-rotation');
  await rail.evaluate(el=>el.scrollIntoView({block:"center"}));
  await page.clock.runFor(500);
  const seen=new Set<string>();
  for(let step=0;step<=30;step++) {
    const cards=rail.locator(".product-card");
    await expect(cards).toHaveCount(4);
    await expect(cards.first()).toContainText("Sản phẩm phong cách "+((step%10)*4+1));
    for(const card of await cards.all()) seen.add(await card.innerText());
    if(step===5) await pageLoaded;
    if(step<30) await page.clock.runFor(7001);
  }
  expect(seen.size).toBe(40);
});

test("offline and timed-out page requests recover without showing an empty grid",async({page,context})=>{
  await page.addInitScript(()=>{
    const timeout=window.setTimeout.bind(window);
    window.setTimeout=((fn:TimerHandler,delay?:number,...args:unknown[])=>
      timeout(fn,delay===7000?500:delay===12000?350:delay===2000?150:delay,...args)) as typeof window.setTimeout;
  });
  let attempts=0;
  await page.route("**/api/collection-look",async route=>{
    const body=route.request().postDataJSON();
    if(body.blockId!=="30000000-0000-4000-8000-000000000002" || body.offset!==24) {
      await route.continue();return;
    }
    attempts++;
    if(attempts===1) {
      await context.setOffline(true);
      await route.abort("internetdisconnected");
      await new Promise(resolve=>setTimeout(resolve,250));
      await context.setOffline(false);return;
    }
    if(attempts===2) {
      // Leave the request pending until the client aborts it.
      await new Promise(resolve=>setTimeout(resolve,800));
      await route.abort().catch(()=>{});return;
    }
    await route.continue();
  });
  await page.goto("/collections/collection-studio-e2e");
  const rail=page.locator('[data-collection-block="30000000-0000-4000-8000-000000000002"] .collection-look-rotation');
  await rail.evaluate(el=>el.scrollIntoView({block:"center"}));
  await page.mouse.move(0,0);
  await expect(rail.locator(".product-card").first().locator("a[href]").first())
    .toHaveAttribute("href","/san-pham/look-e2e-24",{timeout:20000});
  await expect(rail.locator(".product-card")).toHaveCount(4);
  expect(attempts).toBeGreaterThanOrEqual(3);
});

test("shop quick add and viewport changes suspend and immediately resume rotation",async({page})=>{
  await page.clock.install({time:new Date("2026-09-29T12:00:00Z")});
  await page.clock.pauseAt(new Date("2026-09-29T12:00:01Z"));
  await page.goto("/collections/shop-the-look-e2e");
  const rail=page.locator('[data-collection-block="20000000-0000-4000-8000-000000000001"] .collection-look-rotation');
  const first=rail.locator(".product-card").first().locator("a[href]").first();
  const group=rail.locator(".collection-look-controls");
  const waitForIntersection=(visible:boolean)=>rail.evaluate((el,wanted)=>new Promise<void>(resolve=>{
    const observer=new IntersectionObserver(([entry])=>{
      if(entry.isIntersecting===wanted) {observer.disconnect();resolve();}
    });
    observer.observe(el);
  }),visible);
  await rail.evaluate(el=>el.scrollIntoView({block:"center"}));
  await waitForIntersection(true);
  await page.clock.runFor(500);
  await expect(first).toHaveAttribute("href","/san-pham/look-e2e-4");
  await expect(group).toHaveCount(0);
  // Only the first fixture product has multiple variants.
  await page.clock.runFor(15000);
  await expect(first).toHaveAttribute("href","/san-pham/look-e2e-0");
  const cart=rail.locator(".product-cart-button").first();
  await cart.dispatchEvent("click");
  await expect(rail.locator(".product-card-cart-picker")).toBeVisible();
  await page.clock.runFor(9000);
  await expect(first).toHaveAttribute("href","/san-pham/look-e2e-0");
  await cart.dispatchEvent("click");
  await expect(rail.locator(".product-card-cart-picker")).toHaveCount(0);
  await page.clock.runFor(500);
  await expect(first).toHaveAttribute("href","/san-pham/look-e2e-4");
  await page.setViewportSize({width:1000,height:300});
  await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
  await waitForIntersection(false);
  await page.clock.runFor(100);
  await page.clock.runFor(15000);
  await expect(first).toHaveAttribute("href","/san-pham/look-e2e-4");
  await page.setViewportSize({width:1440,height:900});
  await rail.evaluate(el=>el.scrollIntoView({block:"center"}));
  await waitForIntersection(true);
  await page.clock.runFor(500);
  await expect(first).toHaveAttribute("href","/san-pham/look-e2e-8");
});
