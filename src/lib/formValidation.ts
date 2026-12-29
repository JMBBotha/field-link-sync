import { useCallback, useState } from "react";

export type FieldErrors<K extends string = string> = Partial<Record<K, string>>;

/**
 * Scrolls to and focuses the first invalid field matching one of the given field IDs/names.
 * Keeps submit buttons tappable and guides the user directly to what needs fixing.
 */
export function focusFirstInvalidField(fieldKeys: string[], root: ParentNode = document): HTMLElement | null {
  for (const key of fieldKeys) {
    const escaped = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(key) : key;
    const el =
      root.querySelector<HTMLElement>(`[data-field="${escaped}"]`) ??
      root.querySelector<HTMLElement>(`#${escaped}`) ??
      root.querySelector<HTMLElement>(`[name="${escaped}"]`);
    if (el) {
      el.scrollIntoView?.({ behavior: "smooth", block: "center" });
      el.focus?.({ preventScroll: true });
      return el;
    }
  }
  return null;
}

/**
 * Blur-first validation hook:
 * - Validates a field when the user leaves it (onBlur), never on every keystroke before blur.
 * - Once a field has shown an error, re-validates live on change so the error clears immediately when fixed.
 * - On submit, validates all fields, marks them touched, focuses the first invalid field, and returns the errors.
 */
export function useBlurValidation<K extends string>(
  validators: Record<K, (value: string) => string | undefined>
) {
  const [errors, setErrors] = useState<FieldErrors<K>>({});
  const [touched, setTouched] = useState<Partial<Record<K, boolean>>>({});

  const validateField = useCallback(
    (key: K, value: string): string | undefined => {
      const msg = validators[key]?.(value);
      setErrors((prev) => {
        if (prev[key] === msg) return prev;
        const next = { ...prev };
        if (msg) next[key] = msg;
        else delete next[key];
        return next;
      });
      return msg;
    },
    [validators]
  );

  const handleBlur = useCallback(
    (key: K, value: string) => {
      setTouched((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
      validateField(key, value);
    },
    [validateField]
  );

  const handleChange = useCallback(
    (key: K, value: string) => {
      // Only re-check live once the field has shown an error (or been touched with an error)
      if (errors[key] || touched[key]) {
        validateField(key, value);
      }
    },
    [errors, touched, validateField]
  );

  const validateAll = useCallback(
    (values: Record<K, string>, root?: ParentNode): { valid: boolean; errors: FieldErrors<K>; firstMessage?: string } => {
      const nextErrors: FieldErrors<K> = {};
      const nextTouched: Partial<Record<K, boolean>> = {};
      const invalidKeys: K[] = [];
      (Object.keys(validators) as K[]).forEach((key) => {
        nextTouched[key] = true;
        const msg = validators[key](values[key] ?? "");
        if (msg) {
          nextErrors[key] = msg;
          invalidKeys.push(key);
        }
      });
      setTouched((prev) => ({ ...prev, ...nextTouched }));
      setErrors(nextErrors);
      if (invalidKeys.length > 0) {
        focusFirstInvalidField(invalidKeys, root);
        return { valid: false, errors: nextErrors, firstMessage: nextErrors[invalidKeys[0]] };
      }
      return { valid: true, errors: {} };
    },
    [validators]
  );

  const reset = useCallback(() => {
    setErrors({});
    setTouched({});
  }, []);

  return { errors, touched, handleBlur, handleChange, validateField, validateAll, setErrors, reset };
}
