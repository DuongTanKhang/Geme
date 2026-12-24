import assert from "node:assert/strict";
const base="http://localhost:3000";
for(const scope of ["all","JEWELRY","GEMSTONE"]){
 const r=await fetch(base+"/api/home-rail?kind=suggested&page=1&scope="+scope);assert.equal(r.status,200);
 const first=await r.json(), ids=new Set(first.products.map(p=>p.id)), counts={};
 const add=products=>{for(const p of products){if(scope!=="all")assert.equal(p.kind,scope);counts[p.kind]=(counts[p.kind]||0)+1;}};
 add(first.products);
 let more=first.hasMore, page=1;
 while(more){const q=await fetch(base+"/api/home-rail?"+new URLSearchParams({kind:"suggested",scope,page:String(++page),snapshot:first.snapshot}));assert.equal(q.status,200);
 const next=await q.json();assert.equal(next.snapshot,first.snapshot);assert.ok(next.products.length<=12);
 for(const p of next.products){assert.ok(!ids.has(p.id));ids.add(p.id);}add(next.products);more=next.hasMore;assert.ok(page<=17);}
 assert.equal(ids.size,first.total);assert.ok(first.total<=200);console.log(scope,{total:first.total,pages:page,counts});
}
