type Props = {
  widthCm?: number;
  lengthCm?: number;
  onChange: (key: "widthCm" | "lengthCm", value: number | undefined) => void;
  disabled?: boolean;
  compact?: boolean;
};

export function JewelryDimensions({ widthCm, lengthCm, onChange, disabled, compact }: Props) {
  return <div className={compact ? "create-field" : "product-field"}>
    <span>Kích thước (ngang × dài, cm)</span>
    <div className={`${compact ? "create-dimensions" : "product-dimension-fields"} two-dimensions`}>
      <input disabled={disabled} aria-label="Ngang (cm)" type="number" min="0" step="0.01" placeholder="Ngang" value={widthCm ?? ""} onChange={event => onChange("widthCm", event.target.value === "" ? undefined : Number(event.target.value))}/>
      <b>×</b>
      <input disabled={disabled} aria-label="Dài (cm)" type="number" min="0" step="0.01" placeholder="Dài" value={lengthCm ?? ""} onChange={event => onChange("lengthCm", event.target.value === "" ? undefined : Number(event.target.value))}/>
    </div>
  </div>;
}
