import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { blockTypes, createBlock, emptyDocument, safeInternal, safeMediaUrl, validateDocument, validateLayout, validatePublish } from "./collection-contract.js";
test("all block presets validate with required media and identifiers", () => {
  const blocks = blockTypes.map(type=>createBlock(type,randomUUID()));
  for (const b of blocks) {
    if (b.type === "product-spotlight") b.config.productId = randomUUID();
    if (b.type === "video") b.config.url = "https://example.com/video.mp4";
  }
  assert.equal(validateLayout({ schemaVersion: 1, blocks }),null);
  assert.equal(validateLayout({ schemaVersion: 1, blocks: [blocks[0],blocks[0]] }) !== null,true);
});
test("incomplete blocks can be saved but cannot be published", () => {
  const d=emptyDocument(); d.name="Test"; d.slug="test";
  for (const type of ["video","product-spotlight"] as const) {
    d.layout.blocks=[createBlock(type,randomUUID())];
    assert.equal(validateDocument(d),null);
    assert.notEqual(validatePublish(d),null);
    d.layout.blocks[0].enabled=false;
    assert.notEqual(validatePublish(d),null);
  }
});
test("reject duplicate anchors and out-of-range grid settings", () => {
  const a=createBlock("product-grid",randomUUID()), b=createBlock("product-grid",randomUUID());
  a.anchor="same";b.anchor="same";
  assert.notEqual(validateLayout({schemaVersion:1,blocks:[a,b]}),null);
  b.anchor="different";
  if(b.type!=="product-grid") throw new Error("Unexpected block");
  (b.config.grid as {desktop:number}).desktop=7;
  assert.notEqual(validateLayout({schemaVersion:1,blocks:[a,b]}),null);
});
test("reject unsafe URLs, invalid rules, duplicate references and excessive layouts", () => {
  for (const s of ["javascript:alert(1)","data:image/svg+xml,x","//evil.test/x","https://u:p@evil.test/x"]) assert.equal(safeMediaUrl(s),false);
  assert.equal(safeInternal("/collections/a"),true);
  assert.equal(safeInternal("//evil.test"),false);
  const d=emptyDocument(); d.name="Test"; d.slug="test";
  assert.equal(validateDocument(d),null);
  d.membership.rules = { categoryId: "bad" };
  assert.notEqual(validateDocument(d),null);
  assert.notEqual(validateLayout({ schemaVersion: 1, blocks: Array(101).fill({}) }),null);
});

test("banner CTAs require a real label and a safe, complete target", () => {
  const d=emptyDocument();d.name="CTA";d.slug="cta";
  for(const type of ["collection-banner","collection-feature"] as const) {
    const b=createBlock(type,randomUUID());
    if(b.type!=="collection-banner" && b.type!=="collection-feature") throw new Error("Unexpected block");
    b.config.media={desktopUrl:"/image.webp",alt:"",fit:"cover",focusX:50,focusY:50,aspect:"wide"};
    if(b.type==="collection-feature") b.config.showProducts=false;
    d.layout.blocks=[b];
    for(const variant of ["image-right","image-left","full-image","centered"] as const) {
      b.config.variant=variant;
      b.config.cta={label:" Khám phá ",target:{kind:"collection",id:randomUUID()}};
      assert.equal(validateDocument(d),null);
      assert.equal(validatePublish(d),null);
    }
    for(const label of ["","   ","x".repeat(101)]) {
      b.config.cta={label,target:{kind:"internal",href:"/collections"}};
      assert.notEqual(validateDocument(d),null);
    }
    b.config.cta={label:"Xem",target:{kind:"product",id:"missing"}};
    assert.notEqual(validateDocument(d),null);
  }
  for(const path of ["javascript:alert(1)","data:text/plain,x","//evil.test","/%2fevil.test","/admin","/api/test","/redirect?url=https://evil.test","/collections/../admin","/x?next=%2Fadmin","/x%5cfoo"])
    assert.equal(safeInternal(path),false,path);
  for(const path of ["/","/collections","/san-pham/test","/san-pham?sort=price-asc"]) assert.equal(safeInternal(path),true,path);
});
test("shop-the-look rotation validates independently of other product blocks", () => {
  const look=createBlock("shop-the-look",randomUUID());
  if(look.type!=="shop-the-look") throw new Error("Unexpected block");
  look.config.source={mode:"manual",productIds:Array.from({length:1000},()=>randomUUID())};
  const layout=(block:unknown)=>({schemaVersion:1,blocks:[block]});
  for(const intervalSec of [5,7,10,15]) for(const visibleCount of [1,2,3,4,5,6]) {
    assert.equal(validateLayout(layout({...look,config:{...look.config,rotation:{...look.config.rotation,intervalSec,visibleCount}}})),null);
  }
  for(const patch of [{visibleCount:0},{visibleCount:7},{visibleCount:2.5},{intervalSec:6},{autoplay:1},{allProducts:"yes"},{transition:"slide"},{extra:true}]) {
    assert.notEqual(validateLayout(layout({...look,config:{...look.config,rotation:{...look.config.rotation,...patch}}})),null);
  }
  const legacy={...look.config};delete legacy.rotation;
  legacy.source={mode:"manual",productIds:[randomUUID()]};
  assert.equal(validateLayout(layout({...look,config:legacy})),null);
  assert.notEqual(validateLayout(layout({...look,config:{...look.config,source:{mode:"manual",productIds:Array.from({length:1001},()=>randomUUID())}}})),null);
  const grid=createBlock("product-grid",randomUUID());
  if(grid.type!=="product-grid") throw new Error("Unexpected block");
  grid.config.source={mode:"current-collection",sort:"curated",limit:25};
  assert.notEqual(validateLayout(layout(grid)),null);
});
test("landing rejects current collection for publication", () => {
  const d=emptyDocument();d.name="Test";d.slug="test";
  const look=createBlock("shop-the-look",randomUUID());
  if(look.type!=="shop-the-look") throw new Error("Unexpected block");
  look.config.source={mode:"current-collection",sort:"curated",limit:10};
  look.config.media={desktopUrl:"/image.webp",alt:"Test",fit:"cover",focusX:50,focusY:50,aspect:"landscape"};
  d.layout.blocks=[look];
  assert.equal(validateDocument(d,true),null);
  assert.equal(validatePublish(d),null);
  assert.notEqual(validatePublish(d,true),null);
});

test("advanced surfaces validate typed colors and reject CSS injection", async () => {
  const { resolveSurface, themeColors } = await import("./collection-contract.js");
  const block=createBlock("collection-feature",randomUUID());
  if(block.type!=="collection-feature")throw new Error("Unexpected block");
  const layout=()=>({schemaVersion:1,blocks:[block]});
  for(const theme of Object.keys(themeColors) as Array<keyof typeof themeColors>) {
    block.appearance.theme=theme;
    block.appearance.customSurface={background:{mode:"preset",theme}};
    assert.equal(validateLayout(layout()),null);
    assert.equal(resolveSurface(block.appearance.customSurface).needsReview,false);
  }
  block.appearance.customSurface={background:{mode:"solid",hex:"#622B32",opacity:100}};
  block.config.productSurface={background:{mode:"gradient",angle:135,stops:[
    {hex:"#FFFFFF",opacity:50,position:0},{hex:"#E4ECE5",opacity:100,position:50},{hex:"#EBE7DF",opacity:100,position:100}
  ]},textColor:"auto",ctaColor:"#123F36"};
  assert.equal(validateLayout(layout()),null);
  assert.equal(resolveSurface(block.appearance.customSurface).foreground,"#FFFFFF");
  for(const background of [
    {mode:"solid",hex:"url(https://evil.test)",opacity:100},
    {mode:"solid",hex:"#123456; color:red",opacity:100},
    {mode:"solid",hex:"#123456",opacity:101},
    {mode:"solid",hex:"#123456",opacity:NaN},
    {mode:"gradient",angle:360,stops:[{hex:"#FFFFFF",opacity:100,position:0},{hex:"#000000",opacity:100,position:100}]},
    {mode:"gradient",angle:90,stops:[{hex:"#FFFFFF",opacity:100,position:90},{hex:"#000000",opacity:100,position:10}]}
  ]) {
    const bad=structuredClone(block);
    (bad.appearance as {customSurface:unknown}).customSurface={background};
    assert.notEqual(validateLayout({schemaVersion:1,blocks:[bad]}),null);
  }
  assert.equal(resolveSurface({background:{mode:"solid",hex:"#FFFFFF",opacity:100},textColor:"#FFFFFF"}).needsReview,true);
  assert.equal(resolveSurface({background:{mode:"solid",hex:"#FFFFFF",opacity:100},textColor:"url(x)"}).background,resolveSurface(undefined).background);
});
test("feature rotation supports large pools and old snapshots",()=>{
  const b=createBlock("collection-feature",randomUUID());
  if(b.type!=="collection-feature")throw new Error("Unexpected block");
  b.config.source={mode:"manual",productIds:Array.from({length:1000},()=>randomUUID())};
  for(const visibleCount of [1,2,3,4]) for(const intervalSec of [5,7,10,15]) {
    const block={...b,config:{...b.config,rotation:{visibleCount,intervalSec,autoplay:true,transition:"fade",allProducts:false}}};
    assert.equal(validateLayout({schemaVersion:1,blocks:[block]}),null);
  }
  const old=structuredClone(b);delete old.config.rotation;
  old.config.source={mode:"manual",productIds:[]};old.config.grid.desktop=6;
  assert.equal(validateLayout({schemaVersion:1,blocks:[old]}),null);
  for(const visibleCount of [0,5,6,7,2.5]) {
    const invalid={...b,config:{...b.config,rotation:{...b.config.rotation,visibleCount}}};
    assert.notEqual(validateLayout({schemaVersion:1,blocks:[invalid]}),null);
  }
});
test("banner heights are optional and validated for both banner types",()=>{
  for(const type of ["collection-banner","collection-feature"] as const) {
    const block=createBlock(type,randomUUID());
    if(block.type!=="collection-banner" && block.type!=="collection-feature")throw new Error("Unexpected block");
    for(const height of ["auto","compact","standard","tall"] as const) {
      block.config.bannerHeight=height;
      assert.equal(validateLayout({schemaVersion:1,blocks:[block]}),null);
    }
    delete block.config.bannerHeight;
    assert.equal(validateLayout({schemaVersion:1,blocks:[block]}),null);
    const invalid=structuredClone(block);
    (invalid.config as {bannerHeight:unknown}).bannerHeight="900px";
    assert.notEqual(validateLayout({schemaVersion:1,blocks:[invalid]}),null);
  }
});
