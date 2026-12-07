import type { Viewer } from "@/lib/auth/viewer";
import { getKeyValueStore, type KeyValueStore } from "@/lib/storage";
import { scopeStore } from "@/lib/storage/scoped";
import {
  ResumeSchema,
  type Resume,
  type ResumeCreate,
  type ResumeUpdate,
} from "@/lib/schemas/resume";

/** Resumes, one record per key (`<uuid>`) in the `resumes` store. */
export function createResumeRepo(store: KeyValueStore = getKeyValueStore("resumes")) {
  async function read(id: string): Promise<Resume | null> {
    const raw = await store.getJSON(id);
    if (raw === null) return null;
    const parsed = ResumeSchema.safeParse(raw);
    if (!parsed.success) {
      console.warn(`Skipping invalid resume record ${id}.`);
      return null;
    }
    return parsed.data;
  }

  return {
    /** All resumes, newest first. */
    async list(): Promise<Resume[]> {
      const keys = await store.listKeys();
      const records = await Promise.all(keys.map(read));
      return records
        .filter((r): r is Resume => r !== null)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    get: read,

    async create(input: ResumeCreate, now = new Date()): Promise<Resume> {
      const timestamp = now.toISOString();
      const resume: Resume = {
        id: crypto.randomUUID(),
        ...input,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await store.setJSON(resume.id, resume);
      return resume;
    },

    async update(id: string, patch: ResumeUpdate, now = new Date()): Promise<Resume | null> {
      const current = await read(id);
      if (!current) return null;
      const updated: Resume = { ...current, ...patch, updatedAt: now.toISOString() };
      await store.setJSON(id, updated);
      return updated;
    },

    /** Returns false if it did not exist. Drafts keep their own copies (FR-11). */
    async delete(id: string): Promise<boolean> {
      if ((await store.getJSON(id)) === null) return false;
      await store.delete(id);
      return true;
    },
  };
}

/** The resumes of one viewer: the owner's, or one guest's own (lib/storage/scoped.ts). */
export const resumeRepoFor = (viewer: Viewer) =>
  createResumeRepo(scopeStore(getKeyValueStore("resumes"), viewer));
