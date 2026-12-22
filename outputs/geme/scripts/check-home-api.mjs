const base="http://localhost:3000";
for(const [range,min,max] of [["under1",0,1000000],["1to2",1000000,2000000],["2to5",2000000,5000000],["over5",5000000,Infinity]]){
 for(const page of [1,2]){
  const r=await fetch(base+"/api/products/catalog?kind=JEWELRY&priceRange="+range+"&page="+page);const j=await r.json();
  const bad=j.products.filter(p=>{const v=Number(p.price);return !Number.isFinite(v)||v<=0||(range==="under1"?v>=max:range==="over5"?v<=min:range==="2to5"?v<min||v>max:v<min||v>=max)});
  console.log(range,page,"total",j.total,"invalid",bad.length);
 }
}
for(const scope of ["all","JEWELRY","GEMSTONE"]){
 const r=await fetch(base+"/api/home-rail?kind=suggested&page=1&scope="+scope);const j=await r.json();
 console.log(scope,r.status,j.total,j.products?.length,[...new Set(j.products?.map(p=>p.kind))]);
 if(j.hasMore){const q=await fetch(base+"/api/home-rail?"+new URLSearchParams({kind:"suggested",scope,page:"2",snapshot:j.snapshot})); const n=await q.json();console.log("page2",q.status,n.products?.length,new Set([...j.products,...n.products].map(p=>p.id)).size);}
}
