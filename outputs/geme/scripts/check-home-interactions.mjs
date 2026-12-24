import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const browser=await chromium.launch({channel:"msedge",headless:true});
const page=await browser.newPage({viewport:{width:390,height:844}});
const errors=[];page.on("pageerror",e=>errors.push(e.message));
await page.goto("http://localhost:3000/",{waitUntil:"domcontentloaded",timeout:90000});
assert.equal(await page.locator(".home-quick-nav,.home-budget,.home-assurances,.home-featured-filters").count(),0);
const links=await page.locator(".home-style-card,.home-discovery-links a,.home-gemstone-discovery a,.home-journal-grid a").evaluateAll(a=>a.map(x=>x.href));
for(const href of links){
 const r=await page.request.get(href);assert.equal(r.status(),200,href);
 const url=new URL(href); if(url.origin!=="http://localhost:3000") continue;
 const link=page.locator(".home-style-card,.home-discovery-links a,.home-gemstone-discovery a,.home-journal-grid a").filter({visible:true});
 const index=await link.evaluateAll((items,target)=>items.findIndex(item=>item.href===target),href);
 assert.ok(index>=0,href);
 await link.nth(index).click();await page.waitForURL(href,{timeout:30000});
 await page.goto("http://localhost:3000/",{waitUntil:"domcontentloaded"});
}
for(const range of ["under1","1to2","2to5","over5"]){
 const r=await page.request.get("http://localhost:3000/api/products/catalog?kind=JEWELRY&priceRange="+range+"&page=1");
 assert.equal(r.status(),200);
}
await page.goto("http://localhost:3000/san-pham?gia=under1",{waitUntil:"domcontentloaded"});
await page.getByRole("button",{name:/bộ lọc/i}).first().click();
await page.getByRole("radio",{name:/1.000.000 – dưới 2.000.000/}).check();
await page.getByRole("button",{name:"Áp dụng",exact:true}).click();
await page.waitForURL("**/san-pham?gia=1to2");
await page.goBack();await page.waitForURL("**/san-pham?gia=under1");
await page.goForward();await page.waitForURL("**/san-pham?gia=1to2");
assert.deepEqual(errors,[]);
await page.goto("http://localhost:3000/",{waitUntil:"networkidle"});
const rail=page.locator("[data-product-rail]").first();
assert.ok(await rail.locator("article").count()<=24);
const cart=rail.locator("article:not([inert]) .product-cart-button:enabled").first();
await cart.click();
const picker=rail.locator(".product-card-cart-picker button").first();
await page.waitForFunction(()=>sessionStorage.getItem("geme-cart-v1") || document.querySelector(".product-card-cart-picker"));
if(await picker.isVisible()) await picker.click();
await page.waitForFunction(()=>Boolean(sessionStorage.getItem("geme-cart-v1")));
await rail.locator("article:not([inert]) .product-favorite-button").first().click();
await page.waitForURL("**/dang-nhap?next=**");
await browser.close();console.log("Navigation and price filters passed.");
