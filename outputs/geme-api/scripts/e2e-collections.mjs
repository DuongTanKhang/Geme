import { randomUUID } from "node:crypto";
import { blockTypes, createBlock, emptyDocument, validateDocument, validatePublish } from "../dist/collections/collection-contract.js";

// Called only by the isolated E2E server after its database guard.
export async function seedCollectionFixtures(db, databaseUrl) {
  const url = new URL(databaseUrl);
  if (process.env.RUN_POSTGRES_INTEGRATION_TESTS !== "1" || !["127.0.0.1", "localhost"].includes(url.hostname) || url.pathname !== "/geme_e2e_ci") {
    throw new Error("Dedicated E2E database required.");
  }
  const productId = "00000000-0000-4000-8000-000000000001";
  const collectionId = randomUUID();
  const media = { desktopUrl: "/images/home/geme/01-hero-opal.webp", alt: "Ảnh thử nghiệm", fit: "cover", focusX: 50, focusY: 50, aspect: "landscape" };
  const detail = emptyDocument();
  Object.assign(detail, { name: "Bộ sưu tập thử nghiệm", slug: "bo-suu-tap-e2e", showFilters: true });
  detail.membership.productIds = [productId];
  const heading = createBlock("page-heading", randomUUID()); heading.config.title = detail.name;
  const grid = createBlock("product-grid", randomUUID()); grid.config.source = { mode: "current-collection", sort: "curated", limit: 24 };
  detail.layout.blocks = [heading, grid];
  await db.collection.create({ data: { id: collectionId, slug: detail.slug, draft: detail, status: "PUBLISHED", publishedVersion: 1, publishedAt: new Date(),
    products: { create: { productId, sortOrder: 0 } }, revisions: { create: { version: 1, snapshot: detail } } } });
  await db.collection.create({ data: { slug: "bo-suu-tap-an-e2e", draft: { ...detail, slug: "bo-suu-tap-an-e2e" }, status: "HIDDEN" } });

  const landing = emptyDocument(); landing.name = "Collections"; landing.slug = "collections";
  landing.layout.blocks = blockTypes.map(type => {
    const block = createBlock(type, randomUUID());
    const c = block.config;
    if (type === "page-heading") c.title = "Collections";
    if (type === "rich-text") c.description = "Nội dung thử nghiệm";
    if (type === "collection-grid" || type === "related-collections") c.collectionIds = [collectionId];
    if (["collection-banner", "collection-feature", "shop-the-look", "product-spotlight", "image-text"].includes(type)) c.media = media;
    if ("source" in c) c.source = { mode: "manual", productIds: [productId] };
    if (type === "product-spotlight") c.productId = productId;
    if (type === "shop-the-look") c.hotspots = [{ productId, x: 50, y: 50 }];
    if (type === "editorial-mosaic") c.items = [{ media }, { media }];
    if (type === "video") { c.url = "/collection-e2e-video.mp4"; c.poster = media; }
    return block;
  });
  const error = validateDocument(landing, true) || validatePublish(landing);
  if (error) throw new Error(error);
  await db.collectionLanding.update({ where: { key: "collections" }, data: { draft: landing, publishedVersion: 1,
    revisions: { create: { version: 1, snapshot: landing } } } });
  if (process.env.RUN_LOOK_E2E === "1") await seedLookFixtures(db);
}

async function seedLookFixtures(db) {
  const media={desktopUrl:"/images/home/geme/01-hero-opal.webp",alt:"Ảnh thử nghiệm",fit:"cover",focusX:50,focusY:50,aspect:"landscape"};
  const ids=Array.from({length:100},(_,i)=>"10000000-0000-4000-8000-"+String(i+1).padStart(12,"0"));
  await db.product.createMany({data:ids.map((id,i)=>({
    id,sku:"LOOK-E2E-"+i,slug:"look-e2e-"+i,name:"Sản phẩm phong cách "+(i+1)+(i===0?" — thiết kế trang sức đá quý với tên dài để kiểm tra bố cục":""),
    kind:"JEWELRY",status:"ACTIVE",price:100000+i*1000,originalPrice:i===0?125000:undefined,stock:5
  }))});
  await db.productImage.createMany({data:ids.map(productId=>({
    productId,url:"/images/home/geme/01-hero-opal.webp",alt:"Ảnh thử nghiệm",isPrimary:true,sortOrder:0
  }))});
  await db.product.update({where:{id:ids[0]},data:{variants:{create:[
    {optionKey:"A",quality:"A",sku:"LOOK-E2E-VARIANT-A",price:100000,stock:5,sortOrder:0},
    {optionKey:"B",quality:"B",sku:"LOOK-E2E-VARIANT-B",price:100000,stock:5,sortOrder:1}
  ]}}});
  const d=emptyDocument();d.name="Shop the look E2E";d.slug="shop-the-look-e2e";
  d.membership.productIds=ids;
  const look=createBlock("shop-the-look", "20000000-0000-4000-8000-000000000001");
  look.config.title="Phong cách mỗi ngày";look.config.description="Bộ sản phẩm thử nghiệm";
  look.config.media={desktopUrl:"/images/home/geme/01-hero-opal.webp",alt:"Ảnh phong cách",fit:"cover",focusX:50,focusY:50,aspect:"landscape"};
  look.config.source={mode:"manual",productIds:ids.slice(0,10)};
  look.config.hotspots=[{productId:ids[0],x:50,y:50}];
  const all=structuredClone(look);all.id="20000000-0000-4000-8000-000000000002";all.anchor="all-look";
  all.config.title="Toàn bộ sản phẩm";all.config.source={mode:"current-collection",sort:"curated",limit:100};
  all.config.rotation.allProducts=true;all.config.side="right";
  d.layout.blocks=[look,all];
  const error=validateDocument(d)||validatePublish(d);if(error)throw new Error(error);
  await db.collection.create({data:{slug:d.slug,draft:d,status:"PUBLISHED",publishedVersion:1,publishedAt:new Date(),
    products:{create:ids.map((productId,sortOrder)=>({productId,sortOrder}))},
    revisions:{create:{version:1,snapshot:d}}}});
  const premium=emptyDocument();premium.name="Collection Studio E2E";premium.slug="collection-studio-e2e";premium.coverUrl=media.desktopUrl;
  premium.membership.productIds=ids;
  const banner=createBlock("collection-banner","30000000-0000-4000-8000-000000000001");
  banner.config={...banner.config,title:"Khởi đầu mới",description:"THE TẾT EDIT",media};
  const feature=createBlock("collection-feature","30000000-0000-4000-8000-000000000002");
  feature.config={...feature.config,title:"The Green Edit",media,source:{mode:"manual",productIds:ids.slice(0,40)},
    rotation:{visibleCount:4,autoplay:true,intervalSec:7,transition:"fade",allProducts:false},productTitle:"Sắc xanh tuyển chọn"};
  feature.appearance.theme="emerald";
  premium.layout.blocks=[banner,feature];
  const premiumError=validateDocument(premium)||validatePublish(premium);if(premiumError)throw new Error(premiumError);
  const publishedPremium=await db.collection.create({data:{slug:premium.slug,draft:premium,status:"PUBLISHED",publishedVersion:1,publishedAt:new Date(),
    products:{create:ids.map((productId,sortOrder)=>({productId,sortOrder}))},
    revisions:{create:{version:1,snapshot:premium}}}});
  const editorial=emptyDocument();editorial.name="Editorial layout E2E";editorial.slug="editorial-layout-e2e";
  const gridEmpty=createBlock("collection-grid",randomUUID());
  gridEmpty.config.title="Tiêu đề không được xuất hiện";gridEmpty.config.collectionIds=[randomUUID()];
  const gridMixed=createBlock("collection-grid",randomUUID());
  gridMixed.config.title="Bộ sưu tập hợp lệ";gridMixed.config.collectionIds=[randomUUID(),publishedPremium.id];
  const emptyProducts=createBlock("product-grid",randomUUID());
  emptyProducts.config.title="Sản phẩm rỗng không xuất hiện";emptyProducts.config.source={mode:"manual",productIds:[randomUUID()]};
  const bannerOnly=createBlock("collection-feature",randomUUID());
  bannerOnly.config={...bannerOnly.config,title:"Banner không có sản phẩm",media,source:{mode:"manual",productIds:[randomUUID()]}};
  editorial.layout.blocks=[gridEmpty,gridMixed,emptyProducts,bannerOnly];
  const editorialError=validateDocument(editorial)||validatePublish(editorial);if(editorialError)throw new Error(editorialError);
  await db.collection.create({data:{slug:editorial.slug,draft:editorial,status:"PUBLISHED",publishedVersion:1,publishedAt:new Date(),
    revisions:{create:{version:1,snapshot:editorial}}}});
}
