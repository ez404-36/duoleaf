/**
 * Идентификатор одной из двух панелей двухпанельного менеджера.
 * См. docs/glossary.md — «Панель».
 */
export type PanelId = "left" | "right";

/**
 * Источник данных панели: локальная ФС или удалённый хост по SSH (по alias).
 * См. docs/glossary.md — «Источник».
 *
 * `user` (только remote) — эффективный SSH-пользователь сессии, если он
 * переопределён через `UserSelector` (root/другой User из инвентаря);
 * `undefined` — сессия по умолчанию (User хоста из `~/.ssh/config`, а если
 * не задан — `root`, см. backend `TransportManager::effective_user`). Разные
 * `user` для одного `alias` — РАЗНЫЕ источники (разные SFTP-сессии, см.
 * `sameSource`), а не модификатор одного и того же.
 *
 * В Фазе 0 использовалась только структура; реальные источники подключены в
 * Фазе 4.
 */
export type PanelSource =
  | { readonly kind: "local" }
  | { readonly kind: "remote"; readonly alias: string; readonly user?: string };

export const LOCAL_SOURCE: PanelSource = { kind: "local" };

/**
 * Type guard для {@link PanelSource}, приходящего из недоверенного источника
 * (напр. `dataTransfer` DnD или `localStorage` — см. `settings/sessionStore`).
 * `user` необязателен даже для `remote` (сессия по умолчанию — см. документацию
 * {@link PanelSource}), поэтому не проверяется отдельно от `typeof === "string"`.
 */
export function isPanelSource(value: unknown): value is PanelSource {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  if (v.kind === "local") {
    return true;
  }
  if (v.kind !== "remote" || typeof v.alias !== "string") {
    return false;
  }
  return v.user === undefined || typeof v.user === "string";
}

/**
 * Указывают ли два источника на одну и ту же ФС/сессию: local↔local, либо
 * remote с тем же alias И тем же эффективным `user` (см. документацию
 * {@link PanelSource} — разный `user` того же alias открывает отдельную
 * SFTP-сессию, значит это разные источники).
 */
export function sameSource(a: PanelSource, b: PanelSource): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (a.kind === "remote" && b.kind === "remote") {
    return a.alias === b.alias && a.user === b.user;
  }
  return true;
}

/**
 * Человекочитаемая метка источника панели для заголовка.
 */
export function describeSource(source: PanelSource): string {
  switch (source.kind) {
    case "local":
      return "Локальная ФС";
    case "remote":
      return source.alias;
  }
}
