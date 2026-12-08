import { z } from "zod";
import {
  DraftSchema,
  DraftSummarySchema,
  type Draft,
  type DraftSummary,
} from "@/lib/schemas/draft";
import type { Viewer } from "@/lib/auth/viewer";
import { getKeyValueStore, type KeyValueStore } from "@/lib/storage";
import { scopeStore } from "@/lib/storage/scoped";

/** Key of the History index in the `drafts` store (requirements §6). */
export const DRAFT_INDEX_KEY = "_index";
const IndexSchema = z.object({ drafts: z.array(DraftSummarySchema) });

const toSummary = (d: Draft): DraftSummary => DraftSummarySchema.parse(d);

/**
 * Drafts, one record per key (`<uuid>`) with all its versions, plus the `_index` summary
 * list. Blobs has no transactions: the index is rewritten after each change (FR-50).
 */
export function createDraftRepo(store: KeyValueStore = getKeyValueStore("drafts")) {
  async function readIndex(): Promise<DraftSummary[]> {
    const raw = await store.getJSON(DRAFT_INDEX_KEY);
    if (raw === null) return rebuildIndex();
    const parsed = IndexSchema.safeParse(raw);
    return parsed.success ? parsed.data.drafts : [];
  }

  /**
   * The summaries worked out from the drafts themselves. Used when the index is missing, e.g.
   * when a save stopped after the draft was written but before its index was, so those drafts
   * still show up in History. Written back by the next change.
   */
  async function rebuildIndex(): Promise<DraftSummary[]> {
    const keys = (await store.listKeys()).filter((k) => k !== DRAFT_INDEX_KEY);
    const drafts = await Promise.all(keys.map(get));
    return drafts
      .filter((d): d is Draft => d !== null)
      .map(toSummary)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async function writeIndex(update: (drafts: DraftSummary[]) => DraftSummary[]) {
    const drafts = update(await readIndex()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    await store.setJSON(DRAFT_INDEX_KEY, { drafts });
  }

  async function get(id: string): Promise<Draft | null> {
    const raw = await store.getJSON(id);
    if (raw === null) return null;
    const parsed = DraftSchema.safeParse(raw);
    if (!parsed.success) {
      console.warn(`Skipping invalid draft record ${id}.`);
      return null;
    }
    return parsed.data;
  }

  async function save(draft: Draft): Promise<Draft> {
    const valid = DraftSchema.parse(draft);
    await store.setJSON(valid.id, valid);
    const summary = toSummary(valid);
    await writeIndex((list) => [summary, ...list.filter((d) => d.id !== valid.id)]);
    return valid;
  }

  return {
    get,
    /** Creates or replaces a draft and updates the index. */
    save,
    /** History summaries, newest first. */
    list: readIndex,

    async delete(id: string): Promise<boolean> {
      const exists = (await store.getJSON(id)) !== null;
      if (exists) await store.delete(id);
      await writeIndex((list) => list.filter((d) => d.id !== id));
      return exists;
    },

    /** After a resume is deleted its drafts keep their copies but lose the link (FR-11). */
    async detachResume(resumeId: string, now = new Date()): Promise<number> {
      const linked = (await readIndex()).filter((d) => d.resumeId === resumeId);
      let count = 0;
      for (const summary of linked) {
        const draft = await get(summary.id);
        if (!draft) continue;
        await save({ ...draft, resumeId: null, updatedAt: now.toISOString() });
        count++;
      }
      return count;
    },
  };
}

/** The drafts of one viewer: the owner's, or one guest's own (lib/storage/scoped.ts). */
export const draftRepoFor = (viewer: Viewer) =>
  createDraftRepo(scopeStore(getKeyValueStore("drafts"), viewer));
