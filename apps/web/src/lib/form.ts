export type FormState = { error?: string; message?: string; fields?: Record<string, string> };

export function field(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
}
