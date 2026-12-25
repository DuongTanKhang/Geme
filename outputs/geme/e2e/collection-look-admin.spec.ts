import { expect, test, type Page } from "@playwright/test";

test.skip(process.env.RUN_LOOK_ADMIN_E2E !== "1", "Requires isolated Admin and preview development servers");
const admin="http://localhost:3412";
async function openEditor(page:Page) {
  const studio=page.getByRole("button",{name:"Collection Studio",exact:true});
  if(!await studio.isVisible()) await page.getByRole("button",{name:"Sản phẩm",exact:true}).click();
  await studio.click();
  await page.getByPlaceholder("Tìm tên bộ sưu tập…").fill("shop-the-look-e2e");
  const row=page.locator(".cs-table-row").filter({hasText:"Shop the look E2E"});
  await row.getByRole("button",{name:"Chỉnh sửa"}).click();
  await page.getByRole("button",{name:"Bố cục chi tiết"}).click();
}

test("Admin saves rotation and previews the same block on desktop and mobile",async({page})=>{
  test.setTimeout(180_000);
  await page.goto(admin+"/login",{timeout:120_000});
  await page.getByLabel("Tài khoản hoặc email").fill("admin@example.invalid");
  await page.getByLabel("Mật khẩu").fill("e2e-test-only-password");
  await page.getByRole("button",{name:"Đăng nhập",exact:true}).click();
  await openEditor(page);
  await page.getByLabel("Nguồn sản phẩm").selectOption("current-collection");
  await page.getByLabel("Tổng sản phẩm luân phiên").fill("10");
  const count=page.getByLabel("Số ô sản phẩm hiển thị");
  await expect(count.locator("option")).toHaveText(["1","2","3","4","5","6"]);
  await count.selectOption("6");
  await page.getByLabel("Thời gian chuyển").selectOption("7");
  await page.getByRole("button",{name:"Lưu nháp"}).click();
  await expect(page.getByRole("button",{name:"Lưu nháp"})).toBeDisabled();
  const frame=page.frameLocator('iframe[title="Xem trước Storefront"]');
  const look=frame.locator(".collection-shop-look").first();
  await expect(look.locator(".product-card")).toHaveCount(6,{timeout:120_000});
  if(process.env.SAVE_EDITORIAL_SCREENSHOT==="1") {
    const {mkdir}=await import("node:fs/promises");const path=await import("node:path");
    const dir=path.resolve("../../outputs/collection-studio-qa");await mkdir(dir,{recursive:true});
    await page.screenshot({path:path.join(dir,"editorial-admin-desktop.png"),animations:"disabled"});
  }
  await page.getByRole("button",{name:"Mobile",exact:true}).click();
  await expect(look.locator(".product-card")).toHaveCount(6);
  if(process.env.SAVE_EDITORIAL_SCREENSHOT==="1") {
    const path=await import("node:path");
    await page.screenshot({path:path.resolve("../../outputs/collection-studio-qa/editorial-admin-mobile-preview.png"),animations:"disabled"});
  }
  await expect(look.getByRole("button",{name:"Nhóm tiếp theo"})).toBeVisible();
  await look.getByRole("button",{name:"Nhóm tiếp theo"}).click();
  await expect(look.locator(".product-card").first()).toContainText("Sản phẩm phong cách 7");
  await page.reload();
  await openEditor(page);
  await expect(page.getByLabel("Nguồn sản phẩm")).toHaveValue("current-collection");
  await expect(page.getByLabel("Tổng sản phẩm luân phiên")).toHaveValue("10");
  await expect(page.getByLabel("Số ô sản phẩm hiển thị")).toHaveValue("6");
  await expect(page.getByLabel("Thời gian chuyển")).toHaveValue("7");
});

test("Color Studio edits banner and shelf independently",async({page})=>{
  test.setTimeout(180_000);
  await page.goto(admin+"/login");
  await page.getByLabel("Tài khoản hoặc email").fill("admin@example.invalid");
  await page.getByLabel("Mật khẩu").fill("e2e-test-only-password");
  await page.getByRole("button",{name:"Đăng nhập",exact:true}).click();
  const studio=page.getByRole("button",{name:"Collection Studio",exact:true});
  if(!await studio.isVisible()) await page.getByRole("button",{name:"Sản phẩm",exact:true}).click();
  await studio.click();
  await page.getByPlaceholder("Tìm tên bộ sưu tập…").fill("collection-studio-e2e");
  await page.locator(".cs-table-row").filter({hasText:"Collection Studio E2E"}).getByRole("button",{name:"Chỉnh sửa"}).click();
  await page.getByRole("button",{name:"Bố cục chi tiết"}).click();
  await page.locator(".cs-tree-item").filter({hasText:"The Green Edit"}).click();
  await expect(page.getByLabel("Số ô sản phẩm hiển thị").locator("option")).toHaveText(["1","2","3","4"]);
  await page.getByRole("button",{name:"Hiển thị",exact:true}).click();
  const banner=page.locator("fieldset.cs-surface-editor").filter({has:page.locator("legend", {hasText:"Màu banner"})});
  const shelf=page.locator("fieldset.cs-surface-editor").filter({has:page.locator("legend", {hasText:"Màu khu sản phẩm"})});
  await page.getByLabel("Chiều cao banner").selectOption("compact");
  const preview=page.frameLocator('iframe[title="Xem trước Storefront"]');
  await expect(preview.locator(".collection-feature .collection-banner")).toHaveAttribute("data-banner-height","compact",{timeout:120_000});
  await banner.getByLabel("Kiểu nền").selectOption("solid");
  await banner.getByLabel("Mã HEX").fill("#622B32");
  await banner.getByLabel("Độ đục").fill("50");
  await shelf.getByLabel("Kiểu nền").selectOption("gradient");
  await expect(shelf.locator("details.cs-details")).toHaveCount(4);
  await shelf.getByRole("button",{name:"＋ Thêm màu"}).click();
  await expect(shelf.locator("details.cs-details")).toHaveCount(5);
  if(process.env.SAVE_LOOK_SCREENSHOT==="1") {
    const {mkdir}=await import("node:fs/promises");const path=await import("node:path");
    const dir=path.resolve("../../outputs/collection-studio-qa");await mkdir(dir,{recursive:true});
    await banner.screenshot({path:path.join(dir,"premium-color-studio.png"),style:".topbar{visibility:hidden!important}"});
  }
  await page.getByRole("button",{name:"Lưu nháp"}).click();
  await expect(page.getByRole("button",{name:"Lưu nháp"})).toBeDisabled();
  await expect(banner.getByLabel("Mã HEX")).toHaveValue("#622B32");
  await expect(page.getByLabel("Chiều cao banner")).toHaveValue("compact");
});
