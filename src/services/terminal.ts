import { invokeCommand } from "./command";

/**
 * Открывает системный терминал в локальной директории.
 *
 * Сервис изолирует backend-команду от UI: терминал доступен только для
 * локальных путей — remote/MTP пути не существуют на машине приложения.
 */
export async function openLocalTerminal(path: string): Promise<void> {
  await invokeCommand<void>("open_local_terminal", { path });
}
