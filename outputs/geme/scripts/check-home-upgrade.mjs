import { chromium } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
const out = path.resolve("outputs/reports/home-refinement");
await fs.mkdir(out,{recursive:true});
const browser = await chromium.launch({channel:"msedge",headless:true});
const report = [];
for (const width of [320,390,768,1024,1440]) {
  const page = await browser.newPage({viewport:{width,height:width<600?844:900}});
  const errors=[], requests=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>requests.push(r.resourceType()));
  await page.goto("http://localhost:3000/",{waitUntil:"networkidle",timeout:90000});
  const removed = await page.locator(".home-quick-nav,.home-budget,.home-assurances,.home-featured-filters,.home-page .footer-location").count();
  if (removed) throw new Error("Removed sections still visible");
  const metrics=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));
  if(metrics.scrollWidth>width) throw new Error("Horizontal page overflow");
  if(width===390||width===1440){
    for(let y=0;y<await page.evaluate(()=>document.documentElement.scrollHeight);y+=800){await page.evaluate(y=>scrollTo(0,y),y);await page.waitForTimeout(80);}
    await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(350);
    await page.screenshot({path:path.join(out,"after-"+width+".png"),fullPage:true,animations:"disabled"});
  }
  report.push({metrics,requests:requests.length,images:requests.filter(x=>x==="image").length,errors});
  await page.close();
}
await browser.close();
await fs.writeFile(path.join(out,"after.json"),JSON.stringify(report,null,2));
console.log(report);
