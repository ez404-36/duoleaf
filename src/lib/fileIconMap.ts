/**
 * Резолвер имени цветной иконки типа файла по записи ФС.
 *
 * Иконки — из пакета `material-icon-theme` (MIT). Здесь только чистое
 * сопоставление «имя/расширение файла → имя иконки» (без импорта ассетов и
 * без DOM), чтобы логику можно было юнит-тестировать. Собственно URL-ассеты
 * подключаются в {@link ../components/fileIcon}.
 *
 * Приоритет разрешения (см. `iconNameForEntry`):
 *   1. директория → `null` (её рисует монохромная `kind`-иконка-фолбэк);
 *   2. полное имя файла (регистронезависимо) — спец-имена без расширения или с
 *      особым значением (`package.json`, `Dockerfile`, `.gitignore`, …);
 *   3. расширение (последний сегмент после точки, регистронезависимо);
 *   4. иначе `null` (фолбэк на `kind`-иконку file/symlink/other).
 *
 * Таблицы сопоставления сверены с манифестом `generateManifest()` пакета —
 * имена иконок соответствуют реальным файлам `material-icon-theme/icons/*.svg`.
 * Расширения без собственной иконки в теме намеренно НЕ включены (сработает
 * `kind`-фолбэк), поэтому каждое значение здесь гарантированно резолвится в
 * существующий ассет.
 */
import type { FileEntry } from "@/types/sftp";

/**
 * Спец-имена файлов (регистронезависимо, целиком) → имя иконки. Покрывает
 * файлы без расширения (`Dockerfile`, `Makefile`, `LICENSE`) и файлы, чья
 * иконка определяется именем, а не расширением (`package.json` → nodejs).
 */
const NAME_ICON: Readonly<Record<string, string>> = {
  "package.json": "nodejs",
  "tsconfig.json": "tsconfig",
  dockerfile: "docker",
  makefile: "makefile",
  ".gitignore": "git",
  ".gitattributes": "git",
  "readme.md": "readme",
  license: "license",
  ".editorconfig": "editorconfig",
  ".npmrc": "npm",
  ".prettierrc": "prettier",
  ".eslintrc": "eslint",
  "yarn.lock": "yarn",
  "pnpm-lock.yaml": "pnpm",
  "vite.config.ts": "vite",
};

/**
 * Расширение файла (нижний регистр, без точки) → имя иконки. Один и тот же
 * файл иконки может обслуживать несколько расширений (напр. все архивы → zip).
 */
const EXT_ICON: Readonly<Record<string, string>> = {
  js: "javascript",
  jsx: "react",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  tsx: "react_ts",
  json: "json",
  jsonc: "json",
  html: "html",
  htm: "html",
  css: "css",
  scss: "sass",
  sass: "sass",
  less: "less",
  vue: "vue",
  svelte: "svelte",
  astro: "astro",
  py: "python",
  rs: "rust",
  go: "go",
  rb: "ruby",
  php: "php",
  java: "java",
  kt: "kotlin",
  kts: "kotlin",
  c: "c",
  h: "h",
  cpp: "cpp",
  hpp: "hpp",
  cc: "cpp",
  cs: "csharp",
  swift: "swift",
  dart: "dart",
  scala: "scala",
  clj: "clojure",
  ex: "elixir",
  exs: "elixir",
  erl: "erlang",
  hs: "haskell",
  lua: "lua",
  r: "r",
  sql: "database",
  sh: "console",
  bash: "console",
  zsh: "console",
  fish: "console",
  ps1: "powershell",
  bat: "console",
  cmd: "console",
  pl: "prolog",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  ini: "settings",
  cfg: "settings",
  conf: "settings",
  env: "tune",
  xml: "xml",
  csv: "table",
  tsv: "table",
  lock: "lock",
  properties: "settings",
  gradle: "gradle",
  md: "markdown",
  mdx: "mdx",
  txt: "document",
  rtf: "word",
  doc: "word",
  docx: "word",
  odt: "word",
  pdf: "pdf",
  tex: "tex",
  epub: "epub",
  xls: "table",
  xlsx: "table",
  ods: "table",
  ppt: "powerpoint",
  pptx: "powerpoint",
  odp: "powerpoint",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  bmp: "image",
  webp: "image",
  svg: "svg",
  ico: "image",
  tiff: "image",
  avif: "image",
  heic: "image",
  mp4: "video",
  mkv: "video",
  mov: "video",
  avi: "video",
  webm: "video",
  flv: "video",
  wmv: "video",
  m4v: "video",
  mp3: "audio",
  wav: "audio",
  flac: "audio",
  ogg: "video",
  m4a: "audio",
  aac: "audio",
  opus: "audio",
  zip: "zip",
  tar: "zip",
  gz: "zip",
  tgz: "zip",
  bz2: "zip",
  xz: "zip",
  "7z": "zip",
  rar: "zip",
  zst: "zip",
  exe: "exe",
  dll: "dll",
  so: "dll",
  bin: "hex",
  iso: "disc",
  ttf: "font",
  otf: "font",
  woff: "font",
  woff2: "font",
  log: "log",
  key: "key",
  pem: "key",
  crt: "certificate",
  wasm: "webassembly",
  deb: "zip",
  rpm: "zip",
  apk: "android",
};

/**
 * Извлекает расширение имени файла (нижний регистр, без точки) или `null`.
 *
 * - Последний сегмент после точки: `archive.tar.gz` → `gz`, `App.TS` → `ts`.
 * - Dot-файлы без иного расширения (`.gitignore`, `.env`) → `null` (у них нет
 *   расширения в привычном смысле; такие обрабатываются через {@link NAME_ICON}
 *   до вызова этой функции).
 * - Файлы без точки (`Makefile`) → `null`.
 */
export function extensionOf(name: string): string | null {
  const dot = name.lastIndexOf(".");
  // Нет точки, либо точка ведущая (dot-файл: `.gitignore`), либо точка в конце.
  if (dot <= 0 || dot === name.length - 1) {
    return null;
  }
  return name.slice(dot + 1).toLowerCase();
}

/**
 * Имя цветной иконки {@link https://github.com/material-extensions/vscode-material-icon-theme Material Icon Theme}
 * для записи ФС, либо `null`, если сопоставления нет (тогда используется
 * монохромная `kind`-иконка-фолбэк).
 */
export function iconNameForEntry(entry: FileEntry): string | null {
  if (entry.kind === "directory") {
    return null;
  }
  const lower = entry.name.toLowerCase();
  const byName = NAME_ICON[lower];
  if (byName !== undefined) {
    return byName;
  }
  const ext = extensionOf(entry.name);
  if (ext === null) {
    return null;
  }
  return EXT_ICON[ext] ?? null;
}

/**
 * Полный набор имён иконок, используемых резолвером (уникальные значения обеих
 * таблиц). Источник истины для карты URL-ассетов в {@link ../components/fileIcon}:
 * гарантирует, что каждый резолвимый ассет импортирован, и наоборот.
 */
export const USED_ICON_NAMES: readonly string[] = [
  ...new Set([...Object.values(NAME_ICON), ...Object.values(EXT_ICON)]),
].sort();
