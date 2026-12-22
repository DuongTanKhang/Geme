import { chromium } from "@playwright/test";
const browser=await chromium.launch({channel:"msedge",headless:true});
const page=await browser.newPage({viewport:{width:390,height:844}});
const errors=[];page.on("pageerror",e=>errors.push(e.stack));
await page.goto("http://localhost:3000/",{waitUntil:"domcontentloaded",timeout:90000});
for(const label of ["Trang sức","Đá quý tự nhiên","Tất cả","Trang sức","Tất cả"]){
 await page.getByRole("group",{name:"Lọc sản phẩm gợi ý"}).getByRole("button",{name:label,exact:true}).click();
 await page.waitForTimeout(500);
}
await page.waitForTimeout(1500);
console.log("tab errors",errors);
const quick=await page.locator(".home-quick-nav a").evaluateAll(a=>a.map(x=>x.href));
for(const href of quick){
 const r=await page.request.get(href); console.log("quick",href,r.status());
}
for(const range of ["under1","1to2","2to5","over5"]){
 const r=await page.request.get("http://localhost:3000/api/products/catalog?kind=JEWELRY&priceRange="+range+"&page=1");
 const j=await r.json(); console.log("price",range,r.status(),j.total,j.products?.length,j.products?.slice(0,2).map(x=>[x.price,x.isPremiumGemstone]));
}
await page.goto("http://localhost:3000/san-pham?gia=under1",{waitUntil:"domcontentloaded"});
console.log("filter buttons",await page.getByRole("button").allTextContents().then(x=>x.filter(y=>/lọc/i.test(y)).slice(0,10)));
await page.getByRole("button",{name:/bộ lọc/i}).first().click();
await page.getByRole("radio",{name:/1.000.000 – dưới 2.000.000/}).check();
await page.getByRole("button",{name:"Áp dụng",exact:true}).click();
await page.waitForTimeout(600);console.log("apply",page.url());
await page.goBack();await page.waitForTimeout(600);console.log("back",page.url());
await page.goForward();await page.waitForTimeout(600);console.log("forward",page.url(),"errors",errors);
await browser.close();
