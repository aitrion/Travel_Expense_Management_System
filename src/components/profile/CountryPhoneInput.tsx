"use client";

import { getCountries, getCountryCallingCode } from "libphonenumber-js/max";
import { useMemo, useState } from "react";
import type { CountryCode } from "libphonenumber-js";

type CountryPhoneInputProps = {
  country: CountryCode;
  nationalNumber: string;
  disabled: boolean;
  onCountryChange: (country: CountryCode) => void;
  onNumberChange: (number: string) => void;
};

const COUNTRY_NAMES = new Intl.DisplayNames(["en"], { type: "region" });
const COUNTRIES = getCountries().map((country) => ({
  country,
  name: COUNTRY_NAMES.of(country) ?? country,
  callingCode: getCountryCallingCode(country),
  flag: String.fromCodePoint(
    ...country.split("").map((letter) => 127397 + letter.charCodeAt(0)),
  ),
}));

function countryLabel(country: CountryCode): string {
  const option = COUNTRIES.find((item) => item.country === country);
  return option
    ? `${option.flag} ${option.name} (+${option.callingCode})`
    : country;
}

export default function CountryPhoneInput({
  country,
  nationalNumber,
  disabled,
  onCountryChange,
  onNumberChange,
}: CountryPhoneInputProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const selectedCountry = useMemo(
    () => COUNTRIES.find((item) => item.country === country),
    [country],
  );
  const filteredCountries = useMemo(() => {
    const search = query.trim().toLocaleLowerCase();
    return search
      ? COUNTRIES.filter(
          (item) =>
            item.name.toLocaleLowerCase().includes(search) ||
            item.country.toLocaleLowerCase().includes(search) ||
            item.callingCode.includes(search.replace(/^\+/, "")),
        )
      : COUNTRIES;
  }, [query]);

  return (
    <div className="min-w-0">
      <div
        role="group"
        aria-label="Phone country and mobile number"
        className="flex min-w-0 items-stretch rounded-lg border border-slate-300 bg-white focus-within:border-indigo-500 focus-within:ring-4 focus-within:ring-indigo-100"
      >
        <div
          className="relative w-28 shrink-0 border-r border-slate-200 sm:w-32"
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
          <label htmlFor="phone-country" className="sr-only">
            Country code
          </label>
          <input
            id="phone-country"
            type="search"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls="phone-country-options"
            autoComplete="off"
            disabled={disabled}
            aria-label="Country calling code"
            value={
              open
                ? query
                : selectedCountry
                  ? `${selectedCountry.flag} +${selectedCountry.callingCode}`
                  : countryLabel(country)
            }
            onFocus={() => {
              setQuery("");
              setOpen(true);
            }}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setOpen(false);
                setQuery("");
              }
            }}
            className="h-11 w-full min-w-0 rounded-l-lg border-0 bg-transparent px-2 text-sm text-slate-900 outline-none disabled:bg-slate-50 disabled:text-slate-600"
          />
          {open && !disabled && (
            <div
              id="phone-country-options"
              role="listbox"
              aria-label="Countries and calling codes"
              className="absolute left-0 z-20 mt-1 max-h-64 w-64 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
            >
              {filteredCountries.length === 0 ? (
                <p className="px-3 py-2 text-sm text-slate-500">
                  No countries match that search.
                </p>
              ) : (
                filteredCountries.map((item) => (
                  <button
                    key={item.country}
                    type="button"
                    role="option"
                    aria-selected={item.country === country}
                    onClick={() => {
                      onCountryChange(item.country);
                      setOpen(false);
                      setQuery("");
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-slate-700 hover:bg-indigo-50"
                  >
                    <span aria-hidden="true">{item.flag}</span>
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    <span className="shrink-0 text-slate-500">
                      +{item.callingCode}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
        <label htmlFor="phone-national-number" className="sr-only">
          Mobile number
        </label>
        <input
          id="phone-national-number"
          type="tel"
          autoComplete="tel-national"
          inputMode="tel"
          maxLength={32}
          placeholder="Mobile number"
          value={nationalNumber}
          disabled={disabled}
          onChange={(event) => onNumberChange(event.target.value)}
          className="h-11 min-w-0 flex-1 rounded-r-lg border-0 bg-transparent px-3 text-sm text-slate-900 outline-none disabled:bg-slate-50 disabled:text-slate-600"
        />
      </div>
      <span className="mt-1 block text-xs text-slate-500">
        Select your country, then enter the national number.
      </span>
    </div>
  );
}
