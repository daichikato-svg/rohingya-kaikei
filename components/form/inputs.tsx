"use client";

import type { ComponentProps, ReactNode } from "react";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Field } from "./field";

// Server Component からも使えるように、よく使う入力欄を1つの部品にまとめたもの
type Base = { name: string; label: string; hint?: ReactNode; required?: boolean };

export function TextField({ name, label, hint, required, ...props }: Base & ComponentProps<"input">) {
  return <Field {...{ name, label, hint, required }}>{(p) => <Input maxLength={200} {...props} {...p} />}</Field>;
}
export function YenField({ name, label, hint, required, ...props }: Base & ComponentProps<"input">) {
  return <Field {...{ name, label: `${label}（円）`, hint, required }}>{(p) => <Input inputMode="numeric" autoComplete="off" maxLength={14} {...props} {...p} />}</Field>;
}
export function DateField({ name, label, hint, required, ...props }: Base & ComponentProps<"input">) {
  return <Field {...{ name, label, hint, required }}>{(p) => <Input type="date" {...props} {...p} />}</Field>;
}
export function TextareaField({ name, label, hint, required, ...props }: Base & ComponentProps<"textarea">) {
  return <Field {...{ name, label, hint, required }}>{(p) => <Textarea {...props} {...p} />}</Field>;
}
export function SelectField({ name, label, hint, required, options, placeholder, ...props }: Base & ComponentProps<"select"> & { options: { value: string; label: string }[]; placeholder?: string }) {
  return (
    <Field {...{ name, label, hint, required }}>
      {(p) => (
        <Select {...props} {...p}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      )}
    </Field>
  );
}
