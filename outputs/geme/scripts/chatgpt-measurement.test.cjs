
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const source = ts.transpileModule(fs.readFileSync(require.resolve("../app/lib/chatgpt-measurement.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText;
function setup(pixelId, initialConsent) {
  let consent=initialConsent;
  const scripts=[], calls=[], events=[];
  const window={ dispatchEvent: e => events.push(e.type) };
  const document={ getElementById: id => scripts.find(s => s.id===id), createElement: () => ({}), head:{appendChild:s=>scripts.push(s)} };
  const exports={};
  const context={ exports, window, document, process:{env:{NEXT_PUBLIC_OPENAI_ADS_PIXEL_ID:pixelId}},
    Event, require:()=>({readChatgptAdsConsent:()=>consent}) };
  vm.runInNewContext(source,context);
  return { api:exports, window, scripts, events, calls, consent:v=>{consent=v},
    capture:()=>{window.oaiq=(...args)=>calls.push(args)} };
}
test("does not load or measure without consent or a valid pixel",()=>{
  for(const [id,consent] of [["px_123",null],["px_123","denied"],["bad id","granted"]]){
    const t=setup(id,consent);
    assert.equal(t.api.updateChatgptPixel(),false);
    assert.equal(t.api.measureChatgptEvent("items_added",[{id:"SKU",content_type:"product"}]),false);
    assert.equal(t.scripts.length,0);
  }
});
test("initializes once, measures after consent and stops after revocation",()=>{
  const t=setup("px_123","granted");
  assert.equal(t.api.updateChatgptPixel("nonce"),true);
  assert.equal(t.scripts.length,1);
  assert.equal(t.scripts[0].nonce,"nonce");
  assert.equal(t.window.oaiq.q[0][0],"consent");
  assert.equal(t.window.oaiq.q[0][1],false);
  assert.equal(t.window.oaiq.q[1][0],"init");
  t.capture();
  assert.equal(t.api.measureChatgptEvent("items_added",[{id:"SKU",content_type:"product",quantity:2}],200),true);
  assert.equal(t.calls.at(-1)[1],"items_added");
  assert.equal(t.calls.at(-1)[2].currency,"VND");
  t.consent("denied");
  assert.equal(t.api.updateChatgptPixel(),false);
  assert.equal(t.calls.at(-1)[1],false);
  assert.equal(t.api.measureChatgptEvent("items_added",[{id:"SKU",content_type:"product"}]),false);
  assert.equal(t.scripts.length,1);
});
