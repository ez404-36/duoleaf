import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";

/** Локальное состояние загрузки версии: settled означает завершённый запрос. */
interface AppVersionState {
  readonly settled: boolean;
  readonly version: string | null;
}

/**
 * Загружает версию приложения один раз за время жизни экземпляра хука.
 *
 * Параметр `enabled` нужен интерфейсам, которые не должны обращаться к
 * нативному backend до открытия соответствующего диалога. При сбое версия
 * остаётся `null` — потребители показывают безопасный плейсхолдер.
 */
export function useAppVersion(enabled: boolean): string | null {
  const [state, setState] = useState<AppVersionState>({
    settled: false,
    version: null,
  });

  useEffect(() => {
    if (!enabled || state.settled) {
      return;
    }

    let cancelled = false;
    void getVersion()
      .then((loadedVersion) => {
        if (!cancelled) {
          setState({ settled: true, version: loadedVersion });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState({ settled: true, version: null });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, state.settled]);

  return state.version;
}
