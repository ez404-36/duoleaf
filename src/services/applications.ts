/**
 * Системный реестр приложений для пункта «Открыть с помощью».
 *
 * Сервис изолирует backend-команды от UI-слоя. Идентификатор приложения
 * непрозрачен: фронтенд может только выбрать значение, возвращённое тем же
 * backend-реестром, и не формирует команду запуска.
 */
import { invokeCommand } from "./command";

/** Приложение, предложенное ОС для открытия файлов и папок. */
export interface SystemApplication {
  /** Непрозрачный backend-идентификатор записи реестра. */
  readonly id: string;
  /** Отображаемое имя (в локали приложения, если она заявлена). */
  readonly name: string;
  /** Data URL системной иконки; отсутствует, если ОС не дала пригодное изображение. */
  readonly icon?: string;
}

/** Возвращает видимые приложения текущего пользователя. */
export async function listSystemApplications(): Promise<SystemApplication[]> {
  return invokeCommand<SystemApplication[]>("applications_list");
}

/** Открывает абсолютный локальный путь выбранной записью реестра. */
export async function openPathWithApplication(
  path: string,
  applicationId: string,
): Promise<void> {
  await invokeCommand<void>("applications_open_path", {
    path,
    applicationId,
  });
}
