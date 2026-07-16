/**
 * Типы содержимого просмотрщика F3, зеркалящие Rust `core::viewer::ViewContent`.
 */

/** Классифицированное содержимое файла для просмотра. */
export type ViewContent =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "image"; readonly base64: string; readonly mime: string }
  | { readonly kind: "binary"; readonly hexPreview: string; readonly size: number }
  | { readonly kind: "toolarge"; readonly size: number; readonly limit: number };

/** Type guard для {@link ViewContent}, приходящего с backend. */
export function isViewContent(value: unknown): value is ViewContent {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  switch (v.kind) {
    case "text":
      return typeof v.text === "string";
    case "image":
      return typeof v.base64 === "string" && typeof v.mime === "string";
    case "binary":
      return typeof v.hexPreview === "string" && typeof v.size === "number";
    case "toolarge":
      return typeof v.size === "number" && typeof v.limit === "number";
    default:
      return false;
  }
}
