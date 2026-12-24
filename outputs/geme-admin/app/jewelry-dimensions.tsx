"use client";

import { useEffect, useRef, useState } from "react";
import { cmToDisplay, displayToCm, type JewelryDimensionUnit } from "./jewelry-dimensions-value";

type Props = {
  widthCm?: number | null;
  lengthCm?: number | null;
  onChange: (key: "widthCm" | "lengthCm", value: number | undefined) => void;
  disabled?: boolean;
  compact?: boolean;
  unit?: JewelryDimensionUnit;
  onValidationChange?: (key: "widthCm" | "lengthCm", valid: boolean) => void;
};

export function JewelryDimensions({ widthCm, lengthCm, onChange, disabled, compact, unit = "cm", onValidationChange }: Props) {
  const [raw, setRaw] = useState(() => ({ width: cmToDisplay(widthCm, unit), length: cmToDisplay(lengthCm, unit) }));
  const [errors, setErrors] = useState<{ width: string; length: string }>({ width: "", length: "" });
  const focused = useRef<"width" | "length" | null>(null);

  useEffect(() => {
    setRaw((current) => ({
      width: focused.current === "width" ? current.width : cmToDisplay(widthCm, unit),
      length: focused.current === "length" ? current.length : cmToDisplay(lengthCm, unit),
    }));
  }, [widthCm, lengthCm, unit]);

  const change = (field: "width" | "length", key: "widthCm" | "lengthCm", value: string) => {
    setRaw((current) => ({ ...current, [field]: value }));
    const parsed = displayToCm(value, unit);
    setErrors((current) => ({ ...current, [field]: parsed.valid ? "" : parsed.message }));
    onValidationChange?.(key, parsed.valid);
    if (parsed.valid) onChange(key, parsed.value);
  };

  const blur = (field: "width" | "length", key: "widthCm" | "lengthCm", currentValue: number | null | undefined) => {
    focused.current = null;
    if (!errors[field]) setRaw((current) => ({ ...current, [field]: cmToDisplay(currentValue, unit) }));
    onValidationChange?.(key, !errors[field]);
  };

  const input = (field: "width" | "length", key: "widthCm" | "lengthCm", label: string, value: number | null | undefined) => {
    const errorId = `jewelry-dimension-${field}-error`;
    const invalid = Boolean(errors[field]);
    return <>
      <input disabled={disabled} aria-label={`${label} (${unit})`} aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined} inputMode="decimal" type="text" placeholder={label} value={raw[field]} onFocus={() => { focused.current = field; }} onChange={(event) => change(field, key, event.target.value)} onBlur={() => blur(field, key, value)}/>
      {invalid && <small className="jewelry-dimension-error" id={errorId} role="alert">{errors[field]}</small>}
    </>;
  };

  return <div className={compact ? "create-field jewelry-dimensions-field" : "product-field jewelry-dimensions-field"}>
    <span>{unit === "mm" ? "Kích thước (ngang × dài, mm)" : "Kích thước (ngang × dài, cm)"}</span>
    <div className={`${compact ? "create-dimensions" : "product-dimension-fields"} two-dimensions`}>
      <div className="jewelry-dimension-input">{input("width", "widthCm", "Ngang", widthCm)}</div>
      <b>×</b>
      <div className="jewelry-dimension-input">{input("length", "lengthCm", "Dài", lengthCm)}</div>
    </div>
    <small>{unit === "mm" ? "Độ chính xác 0,1 mm. Dữ liệu được lưu trong kho theo cm." : "Nhập tối đa 2 chữ số thập phân."}</small>
  </div>;
}
