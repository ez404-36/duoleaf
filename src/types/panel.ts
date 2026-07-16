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
