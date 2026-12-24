"use client";

export const jewelryMetalOptions = ["Bạc 925", "Bạc 999", "Vàng 10K", "Vàng 14K", "Vàng 18K", "Khác"] as const;
export const jewelryStoneShapeOptions = ["Oval", "Round", "Cushion", "Emerald", "Pear", "Marquise", "Heart", "Princess", "Trillion", "Freeform", "Khác"] as const;

type Props = {
  metalMaterial?: string | null;
  stoneShape?: string | null;
  hasStone: boolean;
  disabled?: boolean;
  compact?: boolean;
  onChange: (field: "metalMaterial" | "stoneShape", value: string | null) => void;
};

export function JewelryProductMetadata({ metalMaterial, stoneShape, hasStone, disabled = false, compact = false, onChange }: Props) {
  const fieldClass = compact ? "create-field" : "product-field";
  return <div className={compact ? "jewelry-product-metadata jewelry-product-metadata--compact" : "jewelry-product-metadata"}>
    <label className={fieldClass}>
      <span>Chất liệu kim loại</span>
      <select disabled={disabled} value={metalMaterial ?? ""} onChange={(event) => onChange("metalMaterial", event.target.value || null)}>
        <option value="">Chưa cập nhật</option>
        {jewelryMetalOptions.map((value) => <option key={value} value={value}>{value}</option>)}
      </select>
    </label>
    {hasStone && <label className={fieldClass}>
      <span>Hình dáng đá chủ</span>
      <select disabled={disabled} value={stoneShape ?? ""} onChange={(event) => onChange("stoneShape", event.target.value || null)}>
        <option value="">Chưa cập nhật</option>
        {jewelryStoneShapeOptions.map((value) => <option key={value} value={value}>{value}</option>)}
      </select>
    </label>}
  </div>;
}
