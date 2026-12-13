import { useState } from 'preact/hooks';
import { t } from '../../src/i18n';

export function SizeField({ label, value, min, max, onChange, step = 1, name }: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  step?: number;
  name?: string;
}) {
  const [invalidText, setInvalidText] = useState<string>();

  return (
    <div class="settings-size">
      <label class="settings-size-exact">
        <span>{label}</span>
        <input type="number" name={name} data-settings-size min={min} max={max} step={step} required
          value={invalidText ?? value} onInput={({ currentTarget }) => {
            if (currentTarget.validity.valid) {
              setInvalidText(undefined);
              onChange(currentTarget.valueAsNumber);
            } else {
              setInvalidText(currentTarget.value);
            }
          }} />
      </label>
      <input type="range" min={min} max={max} step={step} value={value}
        aria-label={t(`${label} (slider)`, `${label} (ползунок)`)} onInput={({ currentTarget }) => {
          setInvalidText(undefined);
          onChange(currentTarget.valueAsNumber);
        }} />
    </div>
  );
}
