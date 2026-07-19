import type { JSX } from "react";
import { useEffect, useState } from "react";
import type { MountPoint } from "@/services/fs";
import * as fs from "@/services/fs";
import { useSettings } from "@/settings/useSettings";
import styles from "./DiskSelector.module.css";

/** Инъекция зависимостей — для тестируемости без Tauri. */
export interface DiskSelectorDeps {
  readonly listDisks: () => Promise<MountPoint[]>;
}

const defaultDeps: DiskSelectorDeps = {
  listDisks: fs.localDisks,
};

export interface DiskSelectorProps {
  /** Текущий путь панели (для подсветки активного диска). */
  readonly currentPath: string;
  /** Выбор диска пользователем — вызывающий навигирует в корень диска. */
  readonly onSelect: (path: string) => void;
  /** Переопределение зависимостей (тесты). */
  readonly deps?: DiskSelectorDeps;
}

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

/**
 * Определяет активный диск: тот, чей `path` — самый длинный префикс
 * `currentPath`. Вложенные точки монтирования (напр. `/` и `/mnt/data`) оба
 * префиксы `/mnt/data/x` — выбираем более специфичную (длиннее). Возвращает
 * `path` активного диска или `null`, если совпадений нет.
 */
function activeDiskPath(disks: readonly MountPoint[], currentPath: string): string | null {
  let best: string | null = null;
  for (const disk of disks) {
    if (isPrefixPath(disk.path, currentPath) && (best === null || disk.path.length > best.length)) {
      best = disk.path;
    }
  }
  return best;
}

/**
 * Является ли `prefix` префиксом-путём `path` на границе компонента пути
 * (а не подстроки): `/mnt` — префикс `/mnt/data`, но не `/mnt2`. Корень `/`
 * — префикс любого абсолютного пути.
 */
function isPrefixPath(prefix: string, path: string): boolean {
  if (prefix === path) {
    return true;
  }
  if (prefix === "/") {
    return path.startsWith("/");
  }
  return path.startsWith(`${prefix}/`);
}

/**
 * Селектор дисков локальной панели: TC-стиль ряд кнопок-дисков над путём.
 * На Windows — логические диски (C:, D:), на Unix — точки монтирования.
 * Список подгружается лениво при монтировании компонента. Активный диск (тот,
 * в котором находится текущий путь) подсвечивается.
 */
export function DiskSelector({ currentPath, onSelect, deps = defaultDeps }: DiskSelectorProps): JSX.Element | null {
  const { t } = useSettings();
  const [disks, setDisks] = useState<MountPoint[] | null>(null);

  // Ленивая загрузка списка дисков при монтировании — синхронизация с внешней
  // системой (ФС), допустимое использование эффекта для data fetching.
  // Ошибка — деградация: селектор скрывается (не критично для работы панели),
  // как индикатор disk usage при недоступной статистике.
  useEffect(() => {
    let cancelled = false;
    deps
      .listDisks()
      .then((list) => {
        if (!cancelled) {
          setDisks(list);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDisks([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [deps]);

  // Пока список не загружен или пуст — ничего не рендерим (не занимаем место).
  if (disks === null || disks.length === 0) {
    return null;
  }

  const active = activeDiskPath(disks, currentPath);

  return (
    <div className={styles.root} role="group" aria-label={t("disk.select")} data-testid="disk-selector">
      {disks.map((disk) => (
        <button
          key={disk.path}
          type="button"
          className={cx(styles.item, disk.path === active && styles.itemActive)}
          title={t("disk.selectDrive", { path: disk.path })}
          data-testid={`disk-selector-${disk.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onSelect(disk.path);
          }}
        >
          {disk.name}
        </button>
      ))}
    </div>
  );
}
