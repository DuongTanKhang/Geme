import test from "node:test";
import assert from "node:assert/strict";
import { getLookGroup, lookGroupIndices, uniqueLookItems } from "../app/lib/collection-look-groups.ts";

test("rotation covers the complete pool without duplicate cards in a group", () => {
  for (const n of [0,1,2,3,4,5,7,10,11,24,25,100,1001]) {
    const items=Array.from({length:n},(_,i)=>({id:String(i)}));
    for (const k of [1,2,3,4]) {
      const seen=new Set();
      const pages=Math.max(1,Math.ceil(n/k));
      for(let group=0;group<pages;group++) {
        const shown=getLookGroup(items,k,group);
        assert.equal(shown.length,Math.min(n,k));
        assert.equal(new Set(shown.map(p=>p.id)).size,shown.length);
        shown.forEach(p=>seen.add(p.id));
        assert.deepEqual(lookGroupIndices(n,k,group+pages),lookGroupIndices(n,k,group));
      }
      assert.equal(seen.size,n);
    }
  }
});
test("last group wraps, negative navigation works and IDs are deduplicated", () => {
  assert.deepEqual(lookGroupIndices(10,4,2),[8,9,0,1]);
  assert.deepEqual(lookGroupIndices(10,4,-1),[8,9,0,1]);
  assert.deepEqual(uniqueLookItems([{id:"a"},{id:"b"},{id:"a"}]).map(p=>p.id),["a","b"]);
});
