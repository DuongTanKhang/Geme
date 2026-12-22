import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { PolicyBody } from "../app/lib/policy-body";
import { PolicyBody as AdminPolicyBody } from "../../geme-admin/app/policy-body";

function render(content: string) {
  const html = renderToStaticMarkup(<PolicyBody content={content}/>);
  assert.equal(html, renderToStaticMarkup(<AdminPolicyBody content={content}/>));
  return html;
}

test("numbered section headings retain numbers through 12", () => {
  const html = render(Array.from({length: 12}, (_, i) => (i + 1) + ". Tiêu đề\n\nĐoạn giải thích.").join("\n\n"));
  for (let i = 1; i <= 12; i++) assert.match(html, new RegExp("<h2>" + i + "\\. Tiêu đề</h2>"));
  assert.doesNotMatch(html, /<ol/);
});

test("subsections, explicit lists, and intervening paragraphs retain numbers", () => {
  const html = render("2.1 Chi tiết\n\nNội dung.\n\n3. Một\n4. Hai\n6. Ba\n\nĐoạn xen giữa.\n\n8. Cuối\n9. Hết");
  assert.match(html, /<h3>2\.1 Chi tiết<\/h3>/);
  assert.match(html, /<ol start="3"><li value="3">Một<\/li><li value="4">Hai<\/li><li value="6">Ba<\/li><\/ol>/);
  assert.match(html, /<ol start="8"><li value="8">Cuối<\/li><li value="9">Hết<\/li><\/ol>/);
});

test("mixed blocks preserve bullets, links and safe text", () => {
  const html = render("## Tiêu đề\n\n- Một\n- Hai\nĐoạn văn [liên hệ](/lien-he)\n\n<script>alert(1)</script> [x](javascript:alert)");
  assert.match(html, /<h2>Tiêu đề<\/h2>/);
  assert.match(html, /<ul><li>Một<\/li><li>Hai<\/li><\/ul>/);
  assert.match(html, /href="\/lien-he"/);
  assert.doesNotMatch(html, /<script|href="javascript:/);
  assert.match(html, /&lt;script&gt;/);
});

test("numbered lines followed by prose in the same block remain headings", () => {
  assert.match(render("1. Phạm vi\r\nNội dung\r\n\r\n2. Thanh toán\r\nNội dung"), /<h2>2\. Thanh toán<\/h2>/);
});
