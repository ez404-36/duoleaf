/**
 * Генерация и разбор Keep a Changelog-совместимого CHANGELOG.md.
 *
 * Логика изолирована от CLI и git, чтобы её можно было тестировать без
 * репозитория. CLI (`scripts/generate-changelog.ts`) добавляет только чтение
 * git-истории и файловой системы.
 */

export const CHANGELOG_SECTIONS = [
  "Added",
  "Changed",
  "Deprecated",
  "Removed",
  "Fixed",
  "Security",
] as const;

export type ChangelogSectionName = (typeof CHANGELOG_SECTIONS)[number];

export interface ChangelogCommit {
  /** Первая строка сообщения коммита. */
  readonly subject: string;
  /** Полное тело сообщения; пустая строка допустима. */
  readonly body?: string;
}

export interface ChangelogSectionInput {
  readonly version: string;
  readonly date: string;
  readonly commits: readonly ChangelogCommit[];
}

/** Убирает `v` и нормализует версию к строке без префикса. */
export function normalizeVersion(version: string): string {
  return version.replace(/^v/i, "");
}

/**
 * Строит диапазон git-ревизий для чтения коммитов релиза. `from` может быть
 * как одиночным ref (тогда к нему присоединяется `to`), так и готовым
 * диапазоном вида `v1.2.3..HEAD` из CI — пустой или не переданный `to` такой
 * диапазон не искажает.
 */
export function changelogRevisionRange(from: string, to?: string): string {
  if (to === undefined || to === "") return from;
  return `${from}..${to}`;
}

function capitalize(value: string): string {
  if (value === "") return value;
  return value[0]!.toUpperCase() + value.slice(1);
}

/** Делает bullet читабельным: строчная буква в конце предложения повышается. */
function sentence(value: string): string {
  const compact = value.replace(/\s+/g, " ").trim();
  return capitalize(compact);
}

function changelogMarkerExists(commit: ChangelogCommit): boolean {
  const haystack = [commit.subject, commit.body ?? ""].join("\n").toLowerCase();
  return /(?:^|\n)changelog:\s*ignore(?:\s|$)/.test(haystack);
}

function parseExplicitSection(body: string): ChangelogSectionName | null {
  const match = body.match(/(?:^|\n)changelog-section:\s*([a-z]+)(?:\s|$)/i);
  if (match === null) return null;
  const requested = capitalize(match[1]!.toLowerCase());
  return (CHANGELOG_SECTIONS as readonly string[]).includes(requested)
    ? (requested as ChangelogSectionName)
    : null;
}

/** Преобразует conventional-commit тип в секцию Keep a Changelog. */
export function changelogSectionForType(type: string): ChangelogSectionName {
  const normalized = type.toLowerCase();
  switch (normalized) {
    case "feat":
    case "added":
      return "Added";
    case "fix":
      return "Fixed";
    case "security":
      return "Security";
    case "removed":
      return "Removed";
    case "deprecated":
      return "Deprecated";
    default:
      // Перфоманс и внутренние типы не получают отдельные секции из спецификации;
      // они остаются в Changed, а не теряются из списка изменений.
      return "Changed";
  }
}

function changelogBullet(commit: ChangelogCommit, description: string): string {
  const scope = commit.subject.match(/^[a-z]+\(([^)]+)\)/i)?.[1];
  const text = sentence(description);
  return scope === undefined ? text : `**${capitalize(scope)}:** ${text}`;
}

/**
 * Создаёт одну секцию релиза. Коммиты с `Changelog: ignore` пропускаются;
 * типы conventional commits группируются, неизвестные попадают в Changed.
 */
export function buildChangelogSection(input: ChangelogSectionInput): string {
  const bullets = new Map<ChangelogSectionName, string[]>();

  for (const commit of input.commits) {
    if (changelogMarkerExists(commit)) continue;
    const match = commit.subject.match(
      /^(feat|fix|security|perf|docs|style|refactor|test|build|ci|chore|revert|added|changed|deprecated|removed)(?:\([^)]+\))?!?:\s*(.+)$/i,
    );
    if (match === null) {
      const list = bullets.get("Changed") ?? [];
      list.push(sentence(commit.subject));
      bullets.set("Changed", list);
      continue;
    }

    const section =
      parseExplicitSection(commit.body ?? "") ?? changelogSectionForType(match[1]!);
    const list = bullets.get(section) ?? [];
    list.push(changelogBullet(commit, match[2]!));
    bullets.set(section, list);
  }

  const bodyParts: string[] = [];
  for (const section of CHANGELOG_SECTIONS) {
    const rawBullets = bullets.get(section);
    if (rawBullets === undefined || rawBullets.length === 0) continue;
    bodyParts.push(`### ${section}\n\n`);
    for (const bullet of [...new Set(rawBullets)]) {
      bodyParts.push(`- ${bullet}\n`);
    }
    bodyParts.push("\n");
  }

  const body =
    bodyParts.length === 0 ? "### Changed\n\n- No user-facing changes.\n\n" : bodyParts.join("");
  return `## [${normalizeVersion(input.version)}] - ${input.date}\n\n${body}`;
}

function findSectionRange(changelog: string, version: string): [number, number] | null {
  const normalized = normalizeVersion(version);
  const headingPattern = new RegExp(
    `^## \\[${normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\] - .*$`,
    "m",
  );
  const match = changelog.match(headingPattern);
  if (match === null || match.index === undefined) return null;

  const start = match.index;
  const restStart = start + match[0].length;
  const nextMatch = changelog.slice(restStart).match(/^## \[/m);
  const end = nextMatch === null || nextMatch.index === undefined
    ? changelog.length
    : restStart + nextMatch.index;
  return [start, end];
}

/**
 * Вставляет или заменяет секцию конкретной версии. Остальные версии и преамбулу
 * функция не изменяет.
 */
export function updateChangelog(changelog: string, section: string): string {
  const version = section.match(/^## \[([^\]]+)\]/)?.[1];
  if (version === undefined) {
    throw new Error("Секция changelog должна начинаться с `## [version]`.");
  }

  const range = findSectionRange(changelog, version);
  if (range !== null) {
    return changelog.slice(0, range[0]) + section + changelog.slice(range[1]);
  }

  const firstVersion = changelog.match(/^## \[/m);
  const insertAt = firstVersion?.index ?? changelog.length;
  const before = changelog.slice(0, insertAt).replace(/\n+$/, "\n");
  const after = changelog.slice(insertAt);
  return `${before}\n${section}${after}`;
}

/** Возвращает полную секцию версии вместе с заголовком `## [...]`. */
export function extractChangelogSection(
  changelog: string,
  version: string,
): string | null {
  const range = findSectionRange(changelog, version);
  if (range === null) return null;
  return changelog.slice(range[0], range[1]).replace(/\n+$/, "\n");
}

/** Возвращает секцию без заголовка — формат body для GitHub Release. */
export function changelogReleaseBody(changelog: string, version: string): string | null {
  const section = extractChangelogSection(changelog, version);
  if (section === null) return null;
  return section.replace(/^## \[[^\]]+\][^\n]*\n/, "").trim();
}
