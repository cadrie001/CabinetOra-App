import React, { useEffect, useRef, useState } from 'react';
import { DisplayUnit } from '../types';
import { formatDimValue, unitNumberToMm } from '../utils/units';

interface DimensionInputProps {
  valueMm: number;
  unit: DisplayUnit;
  onChangeMm: (nextMm: number) => void;
  minMm?: number;
  maxMm?: number;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  title?: string;
}

/**
 * Freely-editable dimension input supporting mm and m without mid-keystroke clamping.
 * Lets the user clear, backspace, or type multi-digit/decimal actual measurements cleanly.
 */
export const DimensionInput: React.FC<DimensionInputProps> = ({
  valueMm,
  unit,
  onChangeMm,
  minMm = 0,
  maxMm = 50000,
  disabled = false,
  className = '',
  placeholder,
  title,
}) => {
  const [draft, setDraft] = useState<string>(() => formatDimValue(valueMm, unit));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(formatDimValue(valueMm, unit));
    }
  }, [valueMm, unit]);

  const parseDraftToMm = (raw: string): number | null => {
    const normalized = raw.trim().replace(',', '.');
    if (
      normalized === '' ||
      normalized === '.' ||
      normalized === '-' ||
      normalized === '-.'
    ) {
      return null;
    }
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed)) return null;
    return unitNumberToMm(parsed, unit);
  };

  const commitValue = (raw: string) => {
    const mm = parseDraftToMm(raw);
    if (mm === null) {
      setDraft(formatDimValue(valueMm, unit));
      return;
    }
    const clamped = Math.max(minMm, Math.min(maxMm, mm));
    onChangeMm(clamped);
    setDraft(formatDimValue(clamped, unit));
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      disabled={disabled}
      title={title}
      placeholder={placeholder}
      value={draft}
      onFocus={(e) => {
        focusedRef.current = true;
        e.currentTarget.select();
      }}
      onChange={(e) => {
        const nextRaw = e.target.value;
        // Allow digits, one decimal separator (. or ,), or empty
        if (!/^[0-9]*[.,]?[0-9]*$/.test(nextRaw.trim())) {
          return;
        }
        setDraft(nextRaw);
        const mm = parseDraftToMm(nextRaw);
        if (mm !== null && mm >= minMm && mm <= maxMm) {
          onChangeMm(mm);
        }
      }}
      onBlur={() => {
        focusedRef.current = false;
        commitValue(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          focusedRef.current = false;
          setDraft(formatDimValue(valueMm, unit));
          e.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
};

interface NumberInputProps {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  decimals?: number;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  title?: string;
}

/**
 * Freely-editable raw numeric input (prices, percentages, thicknesses, counts)
 * with no mid-typing fallback or snapping.
 */
export const NumberInput: React.FC<NumberInputProps> = ({
  value,
  onChange,
  min = 0,
  max = 1000000,
  decimals = 2,
  disabled = false,
  className = '',
  placeholder,
  title,
}) => {
  const formatVal = (v: number) => {
    if (!Number.isFinite(v)) return '0';
    const factor = 10 ** decimals;
    return String(Math.round(v * factor) / factor);
  };

  const [draft, setDraft] = useState<string>(() => formatVal(value));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(formatVal(value));
    }
  }, [value]);

  const parseRaw = (raw: string): number | null => {
    const normalized = raw.trim().replace(',', '.');
    if (normalized === '' || normalized === '.') return null;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const commit = (raw: string) => {
    const parsed = parseRaw(raw);
    if (parsed === null) {
      setDraft(formatVal(value));
      return;
    }
    const factor = 10 ** decimals;
    const rounded = Math.round(parsed * factor) / factor;
    const clamped = Math.max(min, Math.min(max, rounded));
    onChange(clamped);
    setDraft(formatVal(clamped));
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      disabled={disabled}
      title={title}
      placeholder={placeholder}
      value={draft}
      onFocus={(e) => {
        focusedRef.current = true;
        e.currentTarget.select();
      }}
      onChange={(e) => {
        const nextRaw = e.target.value;
        if (!/^[0-9]*[.,]?[0-9]*$/.test(nextRaw.trim())) {
          return;
        }
        setDraft(nextRaw);
        const parsed = parseRaw(nextRaw);
        if (parsed !== null && parsed >= min && parsed <= max) {
          onChange(parsed);
        }
      }}
      onBlur={() => {
        focusedRef.current = false;
        commit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          focusedRef.current = false;
          setDraft(formatVal(value));
          e.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
};
