import { chromium } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
const out = path.resolve("outputs/reports/home-upgrade");
await fs.mkdir(out,{recursive:true});
const browser = await chromium.launch({channel:"msedge",headless:true});
const report = [];
for (const width of [320,390,768,1024,1440]) {
  const page = await browser.newPage({viewport:{width,height:width<600?844:900}, deviceScaleFactor:1});
  const errors=[]; const requests=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>requests.push({type:r.resourceType(),url:r.url()}));
  await page.addInitScript(()=>{
    window.__metrics={lcp:0,cls:0,events:[]};
    try {new PerformanceObserver(l=>{for(const e of l.getEntries()) window.__metrics.lcp=e.startTime}).observe({type:"largest-contentful-paint",buffered:true});}catch{}
    try {new PerformanceObserver(l=>{for(const e of l.getEntries()) if(!e.hadRecentInput)window.__metrics.cls+=e.value}).observe({type:"layout-shift",buffered:true});}catch{}
    try {new PerformanceObserver(l=>{for(const e of l.getEntries()) if(e.interactionId)window.__metrics.events.push(e.duration)}).observe({type:"event",durationThreshold:16,buffered:true});}catch{}
  });
  const response=await page.goto("http://localhost:3000/",{waitUntil:"domcontentloaded",timeout:90000});
  await page.waitForTimeout(1800);
  const initial=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,metrics:window.__metrics}));
  const quick=await page.locator(".home-quick-nav a").evaluateAll(a=>a.map(x=>({text:x.textContent,href:x.getAttribute("href")})));
  const budgets=await page.locator(".home-budget-grid a").evaluateAll(a=>a.map(x=>x.getAttribute("href")));
  if(width===390||width===1440){
    for(let y=0;y<await page.evaluate(()=>document.documentElement.scrollHeight);y+=700){await page.evaluate(y=>scrollTo(0,y),y);await page.waitForTimeout(100);}
    await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(500);
    await page.screenshot({path:path.join(out,width===390?"homepage-mobile.png":"homepage-desktop.png"),fullPage:true,animations:"disabled"});
    const buttons=page.getByRole("group",{name:"Lọc sản phẩm gợi ý"}).getByRole("button");
    for(const label of ["Trang sức","Đá quý tự nhiên","Tất cả","Đá quý tự nhiên","Trang sức","Tất cả"]){
      await page.getByRole("button",{name:label,exact:true}).click();
    }
    await page.waitForTimeout(1500);
  }
  report.push({status:response.status(),initial,quick,budgets,requests:requests.length,errors});
  await page.close();
}
const page=await browser.newPage({viewport:{width:1024,height:900}});
for(const range of ["under1","1to2","2to5","over5"]){
  const r=await page.goto("http://localhost:3000/san-pham?gia="+range,{waitUntil:"domcontentloaded",timeout:90000});
  report.push({range,status:r.status(),canonical:await page.locator('link[rel="canonical"]').getAttribute("href"),robots:await page.locator('meta[name="robots"]').getAttribute("content")});
}
await browser.close();
await fs.writeFile(path.join(out,"browser-report.json"),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
