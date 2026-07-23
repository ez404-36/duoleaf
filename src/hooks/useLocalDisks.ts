/**
 * Ленивая загрузка списка локальных дисков/точек монтирования — источник для
 * {@link DiskSelector} и для группировки вкладок «хост + диск» в
 * `usePanelTabs` (см. `lib/diskRoot.tabGroupKey`). Загружается один раз при
 * монтировании (список дисков не меняется в рамках сессии панели —
 * подключение/отключение съёмных носителей в рантайме поддерживается лишь
 * повторной загрузкой селектора, не отслеживается реактивно).
 *
 * Ошибка загрузки деградирует в пустой список — как и в `DiskSelector`,
 * недоступность списка дисков не должна ронять панель/группировку вкладок
 * (при пустом списке `tabGroupKey` для local схлопывается в один общий ключ,
 * т.е. эффект — «фильтрации по диску нет», не крах).
 */
import { useEffect, useState } from "react";
import type { MountPoint } from "@/services/fs";

/** Инъектируемый загрузчик — обычно `deps.listDisks` менеджера. */
export type ListDisks = () => Promise<MountPoint[]>;

export function useLocalDisks(listDisks: ListDisks | undefined): readonly MountPoint[] {
  const [disks, setDisks] = useState<readonly MountPoint[]>([]);

  // Синхронизация с внешней ФС (список дисков) — допустимое использование
  // эффекта для однократной data fetching при монтировании.
  useEffect(() => {
    if (listDisks === undefined) {
      return;
    }
    let cancelled = false;
    listDisks()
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
  }, [listDisks]);

  return disks;
}
