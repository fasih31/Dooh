import { useId, useRef, useState } from "react";
import { t, tf } from "@/lib/site-lang";

/**
 * Checks a form before it is sent and says what to fix under the field itself, in the page's language. The browser's
 * own bubbles speak the browser's language and go away after a moment. Each field is tied to its message for screen
 * readers, and the keyboard goes to the first field that needs a fix.
 *
 *   const form = useFormErrors();
 *   <form noValidate onInput={form.onInput} onSubmit={(e) => { e.preventDefault(); if (!form.check(e.currentTarget)) return; … }}>
 *     <input {...form.field("email")} type="email" required /> <FieldError form={form} name="email" />
 */
/** Given to show() for a field that is wrong along with another: it is marked, and the form's own message says why. */
export const MARKED = "marked";
type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
export type FormErrors = ReturnType<typeof useFormErrors>;

function problemWith(field: Field): string {
  const value = field.value.trim();
  if (field instanceof HTMLInputElement && field.type === "checkbox") return field.required && !field.checked ? t("Tick this box to carry on.") : "";
  if (field.required && !value) return field.type === "password" ? t("Enter your password.") : field.type === "email" ? t("Enter your email address.") : t("Fill this in.");
  if (!value) return "";
  if (field.type === "email" && field.validity.typeMismatch) return t("Enter a full email address, like name@company.com.");
  const least = "minLength" in field ? field.minLength : -1;
  if (least > 0 && value.length < least) return tf("Use at least {n} characters.", { n: least });
  if (!field.validity.valid) return field.dataset.problem ? t(field.dataset.problem) : t("Check this field.");
  return "";
}

export function useFormErrors() {
  const uid = useId();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const box = useRef<HTMLFormElement | null>(null);
  const idOf = (name: string) => `${uid}-${name}-error`;
  const show = (next: Record<string, string>, form: HTMLFormElement | null = box.current) => {
    setErrors(next);
    const first = form && [...form.elements].find((el) => next[(el as Field).name]);
    if (first instanceof HTMLElement) first.focus();
  };
  return {
    errors,
    /** True when every field is fine. Otherwise shows what to fix and goes to the first of them. */
    check(form: HTMLFormElement): boolean {
      box.current = form;
      const next: Record<string, string> = {};
      for (const el of form.elements) {
        const field = el as Field;
        if (!field.name || field.disabled || !field.willValidate) continue;
        const problem = problemWith(field);
        if (problem) next[field.name] = problem;
      }
      show(next, form);
      return Object.keys(next).length === 0;
    },
    /** What the server said about a field, or MARKED. Goes to the first of them. */
    show,
    onInput(event: React.FormEvent<HTMLFormElement>) {
      const { name } = event.target as Field;
      if (name && errors[name] !== undefined) setErrors(({ [name]: _fixed, ...rest }) => rest);
    },
    field: (name: string, describedBy?: string) => ({
      name,
      "aria-invalid": errors[name] ? (true as const) : undefined,
      "aria-describedby": [errors[name] && errors[name] !== MARKED ? idOf(name) : "", describedBy ?? ""].filter(Boolean).join(" ") || undefined,
    }),
    idOf,
  };
}

/** The message under a field. Nothing is drawn while the field is fine. */
export function FieldError({ form, name, className = "mt-1.5 block text-[14px] leading-5 text-destructive" }: { form: Pick<FormErrors, "errors" | "idOf">; name: string; className?: string }) {
  return form.errors[name] && form.errors[name] !== MARKED ? <span id={form.idOf(name)} className={className}>{form.errors[name]}</span> : null;
}
