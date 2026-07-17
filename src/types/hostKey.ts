/**
 * Типы решения по host-key (TOFU), зеркалящие Rust `HostKeyDecision`.
 * См. docs/glossary.md — «TOFU», «host-key».
 */

/** Решение верификатора по host-key. */
export type HostKeyDecision =
  | { readonly decision: "trusted" }
  | { readonly decision: "unknown"; readonly fingerprint: string }
  | {
      readonly decision: "changed";
      readonly fingerprint: string;
      readonly knownKeyType: string;
    };

/** Требуется ли явное подтверждение пользователя (unknown/changed). */
export function needsConfirmation(d: HostKeyDecision): boolean {
  return d.decision !== "trusted";
}

/** Является ли решение сменой ключа (потенциальная MITM-атака). */
export function isKeyChanged(d: HostKeyDecision): boolean {
  return d.decision === "changed";
}

/** Type guard для {@link HostKeyDecision}, приходящего с backend. */
export function isHostKeyDecision(value: unknown): value is HostKeyDecision {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  switch (v.decision) {
    case "trusted":
      return true;
    case "unknown":
      return typeof v.fingerprint === "string";
    case "changed":
      return typeof v.fingerprint === "string" && typeof v.knownKeyType === "string";
    default:
      return false;
  }
}
