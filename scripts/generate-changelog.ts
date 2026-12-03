#!/usr/bin/env node
/**
 * CLI для CI: строит секцию релиза из conventional commits и извлекает её
 * для body GitHub Release. Node 24 запускает этот TypeScript через
 * встроенный type-stripping (`node --experimental-strip-types`).
 */
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { promisify } from "node:util";
import {
  buildChangelogSection,
  changelogRevisionRange,
  changelogReleaseBody,
  extractChangelogSection,
  normalizeVersion,
  updateChangelog,
} from "../src/lib/changelog.ts";

const execFileAsync = promisify(execFile);

interface UpdateOptions {
  readonly version: string;
  readonly from: string;
  /** Пустая строка — `from` уже содержит готовый диапазон. */
  readonly to: string;
  readonly changelog: string;
  readonly date?: string | undefined;
  readonly write: boolean;
}

async function readCommits(range: string): Promise<Array<{ subject: string; body: string }>> {
  const { stdout } = await execFileAsync("git", [
    "log",
    "--no-merges",
    `--format=%s%x00%b%x1e`,
    range,
  ]);

  return stdout
    .split("\x1e")
    .map((record) => record.replace(/^\n+/, ""))
    .filter((record) => record.trim() !== "")
    .map((record) => {
      const separator = record.indexOf("\0");
      if (separator < 0) {
        return { subject: record.trim(), body: "" };
      }
      return {
        subject: record.slice(0, separator).trim(),
        body: record.slice(separator + 1).trim(),
      };
    });
}

function utcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

async function update(options: UpdateOptions): Promise<void> {
  const commits = await readCommits(changelogRevisionRange(options.from, options.to));
  const section = buildChangelogSection({
    version: options.version,
    date: options.date ?? utcDate(),
    commits,
  });
  const changelog = await readFile(options.changelog, "utf8");
  const updated = updateChangelog(changelog, section);

  if (!options.write) {
    process.stdout.write(updated);
    return;
  }
  await writeFile(options.changelog, updated, "utf8");
  process.stdout.write(`Updated ${options.changelog} for v${normalizeVersion(options.version)}\n`);
}

async function extract(version: string, changelog: string, bodyOnly: boolean): Promise<void> {
  const source = await readFile(changelog, "utf8");
  const result = bodyOnly
    ? changelogReleaseBody(source, version)
    : extractChangelogSection(source, version);
  if (result === null) {
    throw new Error(`CHANGELOG.md does not contain a section for v${normalizeVersion(version)}`);
  }
  process.stdout.write(result);
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      version: { type: "string" },
      from: { type: "string" },
      to: { type: "string", default: "" },
      changelog: { type: "string", default: "CHANGELOG.md" },
      date: { type: "string" },
      write: { type: "boolean", default: false },
      "body-only": { type: "boolean", default: false },
    },
  });

  const command = positionals[0];
  if (command === "update") {
    if (values.version === undefined || values.from === undefined) {
      throw new Error("update requires --version and --from");
    }
    await update({
      version: values.version,
      from: values.from,
      to: values.to,
      changelog: values.changelog,
      date: values.date,
      write: values.write,
    });
    return;
  }

  if (command === "extract") {
    if (values.version === undefined) {
      throw new Error("extract requires --version");
    }
    await extract(values.version, values.changelog, values["body-only"]);
    return;
  }

  throw new Error("Usage: generate-changelog.ts update|extract [--help]");
}

await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
