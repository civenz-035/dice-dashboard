import { memo, useRef, useState, useCallback } from 'react';

/**
 * StableNumberInput - Number input that doesn't lose cursor focus on re-render
 * Uses local state for display value and only calls onChange onBlur
 */
interface StableNumberInputProps {
  value: number;
  onChange: (value: number) => void;
  step?: number;
  min?: number;
  max?: number;
  className?: string;
}

export const StableNumberInput = memo(function StableNumberInput({
  value,
  onChange,
  step = 0.01,
  min,
  max,
  className = "w-full bg-gray-950 border border-gray-800 rounded px-2 py-1 text-xs text-dark-on-surface focus:border-gray-600 focus:outline-none"
}: StableNumberInputProps) {
  // Local ref for the input element
  const inputRef = useRef<HTMLInputElement>(null);
  // Local state for editing (doesn't trigger parent re-render)
  const [editValue, setEditValue] = useState<string>(String(value));
  const [isEditing, setIsEditing] = useState(false);

  const handleFocus = useCallback(() => {
    setIsEditing(true);
    setEditValue(String(value));
  }, [value]);

  const handleBlur = useCallback(() => {
    setIsEditing(false);
    const num = parseFloat(editValue);
    if (!isNaN(num)) {
      let finalValue = num;
      if (min !== undefined) finalValue = Math.max(min, finalValue);
      if (max !== undefined) finalValue = Math.min(max, finalValue);
      onChange(finalValue);
    }
  }, [editValue, onChange, min, max]);

  const handleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setEditValue(e.target.value);
  }, []);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      inputRef.current?.blur();
    }
  }, []);

  return (
    <input
      ref={inputRef}
      type="number"
      value={isEditing ? editValue : value}
      step={step}
      min={min}
      max={max}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      className={className}
    />
  );
});

/**
 * StableTextInput - Text input that doesn't lose cursor focus
 */
interface StableTextInputProps {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
}

export const StableTextInput = memo(function StableTextInput({
  value,
  onChange,
  className = "w-full bg-gray-950 border border-gray-800 rounded px-2 py-1 text-xs text-dark-on-surface focus:border-gray-600 focus:outline-none",
  placeholder
}: StableTextInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [editValue, setEditValue] = useState(value);
  const [isEditing, setIsEditing] = useState(false);

  const handleFocus = useCallback(() => {
    setIsEditing(true);
    setEditValue(value);
  }, [value]);

  const handleBlur = useCallback(() => {
    setIsEditing(false);
    onChange(editValue);
  }, [editValue, onChange]);

  const handleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setEditValue(e.target.value);
  }, []);

  return (
    <input
      ref={inputRef}
      type="text"
      value={isEditing ? editValue : value}
      placeholder={placeholder}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onChange={handleChange}
      className={className}
    />
  );
});
