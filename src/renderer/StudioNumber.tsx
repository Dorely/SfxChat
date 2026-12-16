import { useState } from "react";

// Keep intermediate input such as a minus sign editable until blur.
export function StudioNumber({
  label,
  value,
  change,
  min = 0,
  max = 1,
  step = 0.01,
}: {
  label: string;
  value: number;
  change: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  const [entry, setEntry] = useState<string>();
  return (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={entry ?? value}
        onBlur={() => setEntry(undefined)}
        onChange={(e) => {
          setEntry(e.target.value);
          if (Number.isFinite(e.target.valueAsNumber)) change(e.target.valueAsNumber);
        }}
      />
    </label>
  );
}
