/**
 * Идентификатор одной из двух панелей двухпанельного менеджера.
 * См. docs/glossary.md — «Панель».
 */
export type PanelId = "left" | "right";

/**
 * Источник данных панели: локальная ФС или удалённый хост по SSH (по alias).
 * См. docs/glossary.md — «Источник».
 *
 * В Фазе 0 используется только структура; реальные источники подключаются в Фазе 4.
 */
export type PanelSource =
  | { readonly kind: "local" }
  | { readonly kind: "remote"; readonly alias: string };

export const LOCAL_SOURCE: PanelSource = { kind: "local" };

/** Указывают ли два источника на одну и ту же ФС (local↔local или один и тот же remote-alias). */
export function sameSource(a: PanelSource, b: PanelSource): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (a.kind === "remote" && b.kind === "remote") {
    return a.alias === b.alias;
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
