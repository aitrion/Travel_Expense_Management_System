"use client";

import { useState } from "react";

export default function PasswordField({
  id,
  label,
  name,
  autoComplete,
  minLength,
  pattern,
}: {
  id: string;
  label: string;
  name: string;
  autoComplete: string;
  minLength?: number;
  pattern?: string;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div>
      <label
        htmlFor={id}
        className="mb-2 block text-sm font-medium text-slate-700"
      >
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          required
          minLength={minLength}
          maxLength={72}
          pattern={pattern}
          className="h-12 w-full rounded-lg border border-slate-300 bg-white px-3 pr-20 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="absolute inset-y-0 right-3 my-auto h-fit text-xs font-semibold text-slate-600 hover:text-indigo-700"
        >
          {visible ? "Hide" : "Show"}
        </button>
      </div>
    </div>
  );
}
