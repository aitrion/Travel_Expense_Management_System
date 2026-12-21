"use client";

import { useMemo, useState } from "react";
import {
  getCurrencyLabel,
  getSupportedCurrencyCodes,
} from "@/lib/currencies";

type CurrencyPickerProps = {
  value: string;
  disabled?: boolean;
  onChange: (currency: string) => void;
};

const CURRENCY_OPTIONS = getSupportedCurrencyCodes().map((code) => ({
  code,
  label: getCurrencyLabel(code),
}));

export default function CurrencyPicker({
  value,
  disabled = false,
  onChange,
}: CurrencyPickerProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [originalValue, setOriginalValue] = useState(value);
  const selectedLabel =
    CURRENCY_OPTIONS.find((option) => option.code === value)?.label ?? value;
  const filteredOptions = useMemo(() => {
    const search = query.trim().toLocaleLowerCase();
    return search
      ? CURRENCY_OPTIONS.filter((option) =>
          option.label.toLocaleLowerCase().includes(search),
        )
      : CURRENCY_OPTIONS;
  }, [query]);

  return (
    <div
      className="relative"
      onBlur={(event) => {
        const nextTarget = event.relatedTarget;
        if (
          !(nextTarget instanceof Node) ||
          !event.currentTarget.contains(nextTarget)
        ) {
          setOpen(false);
          setQuery("");
        }
      }}
    >
      <label
        htmlFor="trip-currency"
        className="block text-sm font-medium text-slate-700"
      >
        Currency
      </label>
      <input
        id="trip-currency"
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls="trip-currency-options"
        autoComplete="off"
        required
        disabled={disabled}
        value={open ? query : selectedLabel}
        onFocus={() => {
          setOriginalValue(value);
          setQuery("");
          setOpen(true);
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          onChange("");
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            setOpen(false);
            setQuery("");
            onChange(originalValue);
          }
        }}
        className="mt-2 h-11 w-full rounded-lg border border-slate-300 px-3 text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100 disabled:bg-slate-50"
      />
      {open && !disabled && (
        <div
          id="trip-currency-options"
          role="listbox"
          aria-label="Supported currencies"
          className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
        >
          {filteredOptions.length === 0 ? (
            <p className="px-3 py-2 text-sm text-slate-500">
              No supported currencies match that search.
            </p>
          ) : (
            filteredOptions.map((option) => (
              <button
                key={option.code}
                type="button"
                role="option"
                aria-selected={option.code === value}
                onClick={() => {
                  onChange(option.code);
                  setOriginalValue(option.code);
                  setOpen(false);
                  setQuery("");
                }}
                className="w-full rounded-md px-3 py-2 text-left text-sm text-slate-700 hover:bg-indigo-50"
              >
                {option.label}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
