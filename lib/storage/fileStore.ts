import { mkdir, readdir, readFile, rm, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { assertValidKey, type KeyValueStore, type StoreName } from "./types";

// Keys are URI-encoded so any key maps to a safe file name.
const toFileName = (key: string) => `${encodeURIComponent(key)}.json`;
const fromFileName = (file: string) => decodeURIComponent(file.slice(0, -".json".length));

/** Error codes Windows gives while antivirus or the search indexer briefly holds a new file. */
const BUSY_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);
const RENAME_DELAYS_MS = [10, 20, 40, 80, 160, 320, 640, 1000];

/**
 * Renames `from` to `to`, waiting and retrying while Windows reports the file as busy. Right
 * after a file is written, antivirus or the indexer may have it open for a moment, and the
 * rename then fails with EPERM even though nothing is wrong.
 */
export async function renameWithRetry(
  from: string,
  to: string,
  move: (from: string, to: string) => Promise<void> = rename,
  delays: readonly number[] = RENAME_DELAYS_MS,
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await move(from, to);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "";
      if (!BUSY_CODES.has(code) || attempt >= delays.length) throw error;
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
  }
}

/** Stores each key as a JSON file under `<baseDir>/<store>/`. For local development and tests. */
export function createFileStore(name: StoreName, baseDir: string): KeyValueStore {
  const dir = path.resolve(baseDir, name);
  const fileFor = (key: string) => path.join(dir, toFileName(key));

  return {
    async getJSON<T>(key: string) {
      assertValidKey(key);
      try {
        return JSON.parse(await readFile(fileFor(key), "utf8")) as T;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async setJSON(key, value) {
      assertValidKey(key);
      await mkdir(dir, { recursive: true });
      // Write to a temporary file first so a crash never leaves half a file behind.
      const target = fileFor(key);
      const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(temp, JSON.stringify(value), "utf8");
      try {
        await renameWithRetry(temp, target);
      } catch (error) {
        await rm(temp, { force: true });
        throw error;
      }
    },
    async setJSONIfAbsent(key, value) {
      assertValidKey(key);
      await mkdir(dir, { recursive: true });
      try {
        // "wx" fails if the file already exists, so only one writer can create it.
        await writeFile(fileFor(key), JSON.stringify(value), { encoding: "utf8", flag: "wx" });
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
        throw error;
      }
    },
    async delete(key) {
      assertValidKey(key);
      await rm(fileFor(key), { force: true });
    },
    async listKeys(prefix = "") {
      let files: string[];
      try {
        files = await readdir(dir);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw error;
      }
      return files
        .filter((f) => f.endsWith(".json"))
        .map(fromFileName)
        .filter((k) => k.startsWith(prefix))
        .sort();
    },
  };
}
