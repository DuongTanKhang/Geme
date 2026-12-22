import Image from "next/image";
import { NotFoundActions } from "./not-found-actions";
import styles from "./geme-not-found.module.css";

export function GemeNotFound({ product = false }: { product?: boolean }) {
  return <main className={styles.page}>
    <section className={styles.grid} aria-labelledby="geme-404-title">
      <div className={styles.copy}>
        <p className={styles.code}>404{product ? " · Không tìm thấy sản phẩm" : ""}</p>
        <h1 id="geme-404-title">{product ? "Không tìm thấy sản phẩm" : "Không tìm thấy trang"}</h1>
        <p className={styles.description}>{product
          ? "Sản phẩm này có thể đã đổi đường dẫn hoặc không còn hiển thị. Bạn có thể xem các mẫu khác tại GEME."
          : "Đường dẫn này có thể đã thay đổi hoặc trang không còn trên GEME. Bạn có thể tiếp tục khám phá các sản phẩm đang có."}</p>
        <NotFoundActions product={product} />
      </div>
      <div className={styles.media} aria-hidden="true">
        <Image src="/images/errors/geme-404-ring.webp" alt="" fill unoptimized loading="eager" sizes="(max-width: 680px) 100vw, 50vw" className={styles.photo} />
      </div>
    </section>
  </main>;
}
