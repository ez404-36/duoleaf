/**
 * Единая точка вызова Tauri-команд с нормализацией реджекта.
 *
 * Tauri отклоняет команду ЗНАЧЕНИЕМ, а не `Error`-объектом: раньше это была
 * строка, и весь код читал её через `e instanceof Error ? e.message :
 * String(e)`. Теперь backend отдаёт структуру `{ code, params, message }` — без
 * нормализации `String(e)` дал бы `"[object Object]"` и молча сломал бы все
 * существующие обработчики. Это граница, на которой форма реджекта
 * валидируется (разбор — {@link toFsError}).
 *
 * `FsError extends Error`, поэтому `.message` продолжает работать у всех
 * существующих потребителей — это мост совместимости.
 */
import { invoke } from "@tauri-apps/api/core";
import { toFsError } from "@/types/fsError";

/**
 * Вызывает Tauri-команду, нормализуя реджект в `FsError`.
 *
 * Используется всеми доменными сервисами (`fs`, `sshInventory`, `archive`,
 * `search`) — единая схема ошибок требует единой точки входа, иначе часть
 * команд продолжила бы реджектиться сырым значением.
 */
export async function invokeCommand<T = unknown>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  try {
    // Команды без аргументов вызываются одним параметром: `invoke(cmd,
    // undefined)` семантически эквивалентен, но меняет наблюдаемую форму
    // вызова, а обёртка должна быть прозрачной для вызывающих.
    return await (args === undefined ? invoke<T>(cmd) : invoke<T>(cmd, args));
  } catch (e: unknown) {
    throw toFsError(e);
  }
}
