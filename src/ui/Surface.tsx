import { createElement, type HTMLAttributes, type JSX } from "react";
import styles from "./Surface.module.css";

export type SurfaceTag = "div" | "section" | "aside";

export type SurfaceTone = "panel" | "elevated" | "canvas";

export type SurfacePadding = "none" | "sm" | "md" | "lg";

export interface SurfaceProps extends HTMLAttributes<HTMLElement> {
  /** Семантический тег: layout нейтрален к визуалу поверхности. */
  readonly as?: SurfaceTag;
  /** Слой интерфейса: обычная поверхность, приподнятый попап или подложка. */
  readonly tone?: SurfaceTone;
  /** Внутренние отступы ui-kit; кастомный padding не хардкодится. */
  readonly padding?: SurfacePadding;
  /** Скругление поверхности. */
  readonly rounded?: boolean;
  /** Наведение и «поднятие» для кликабельных карточек/мини-панелей. */
  readonly interactive?: boolean;
  /** Класс-модификатор для раскладки. */
  readonly className?: string | undefined;
}

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | false | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

/**
 * Базовая поверхность ui-kit: карточка, блок настроек, контейнер пустого
 * состояния. Поверхность задаёт фон, границу и радиус, но не диктует
 * семантику — тег выбирает потребитель.
 */
export function Surface({
  as = "div",
  tone = "panel",
  padding = "none",
  rounded = true,
  interactive = false,
  className,
  children,
  ...rest
}: SurfaceProps): JSX.Element {
  return createElement(
    as,
    {
      ...rest,
      className: cx(
        styles.surface,
        styles[tone],
        styles[`padding-${padding}`],
        rounded ? styles.rounded : undefined,
        interactive ? styles.interactive : undefined,
        className,
      ),
    },
    children,
  );
}
