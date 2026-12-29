import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { StudyTip } from '../src/types';
import {
  syncStudyCollection,
  undoAppliedStudyConflict,
  type StudySyncConflict,
} from '../src/utils/cloudStudySync';

class MemoryStorage {
  private readonly values = new Map<string, string>();

  clear() {
    this.values.clear();
  }

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    this.values.set(key, String(value));
  }

  removeItem(key: string) {
    this.values.delete(key);
  }
}

const storage = new MemoryStorage();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });

type CloudFixture = {
  id: string;
  payload: StudyTip | null;
  updated_at: string;
  deleted_at: string | null;
};

function createSupabaseFixture(cloudRows: CloudFixture[], onWrite?: () => Promise<void>) {
  type WriteRow = Partial<CloudFixture> & { user_id?: string };
  const inserts: WriteRow[] = [];
  const updates: Array<{ row: WriteRow; filters: Record<string, string> }> = [];
  const client = {
    from: () => ({
      select: () => ({
        eq: async () => ({ data: cloudRows, error: null }),
      }),
      insert: (row: WriteRow) => ({
        select: async () => {
          inserts.push(row);
          await onWrite?.();
          return { data: [{ id: row.id }], error: null };
        },
      }),
      update: (row: WriteRow) => {
        const filters: Record<string, string> = {};
        const query = {
          eq: (key: string, value: string) => {
            filters[key] = value;
            return query;
          },
          select: async () => {
            updates.push({ row, filters });
            await onWrite?.();
            const match = cloudRows.find((cloud) => cloud.id === filters.id && cloud.updated_at === filters.updated_at);
            return { data: match ? [{ id: match.id }] : [], error: null };
          },
        };
        return query;
      },
    }),
  } as unknown as SupabaseClient;

  return { client, inserts, updates };
}

function makeTip(overrides: Partial<StudyTip> = {}): StudyTip {
  return {
    id: 'tip-1',
    title: 'Active recall',
    authorName: 'Student',
    category: 'active_recall',
    content: 'Write what you remember, then check your notes.',
    tags: ['memory'],
    likes: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    ...overrides,
  };
}

test('undoing a newer account update restores local content as a newer local revision', () => {
  const localTip = makeTip({ content: 'My local draft.', updatedAt: '2026-01-02T00:00:00.000Z' });
  const accountTip = makeTip({ content: 'New account version.', updatedAt: '2026-01-03T00:00:00.000Z' });
  const conflict: StudySyncConflict = {
    id: localTip.id,
    collection: 'study_tips',
    local: localTip,
    account: accountTip,
    localUpdatedAt: localTip.updatedAt ?? localTip.createdAt,
    accountUpdatedAt: accountTip.updatedAt ?? accountTip.createdAt,
    newerSource: 'account',
  };

  const undoneTip = undoAppliedStudyConflict(conflict, accountTip);

  assert.equal(undoneTip.content, localTip.content);
  assert.ok(Date.parse(undoneTip.updatedAt ?? '') > Date.parse(conflict.accountUpdatedAt));
});

test('does not undo an account update over a study item edited afterward', () => {
  const localTip = makeTip({ content: 'My local draft.', updatedAt: '2026-01-02T00:00:00.000Z' });
  const accountTip = makeTip({ content: 'New account version.', updatedAt: '2026-01-03T00:00:00.000Z' });
  const conflict: StudySyncConflict = {
    id: localTip.id,
    collection: 'study_tips',
    local: localTip,
    account: accountTip,
    localUpdatedAt: localTip.updatedAt ?? localTip.createdAt,
    accountUpdatedAt: accountTip.updatedAt ?? accountTip.createdAt,
    newerSource: 'account',
  };

  assert.throws(
    () => undoAppliedStudyConflict(conflict, makeTip({ content: 'Edited after sync.' })),
    /changed again/,
  );
});

test('does not write a cloud row that already matches the local item', async () => {
  storage.clear();
  const tip = makeTip();
  const updatedAt = tip.updatedAt ?? tip.createdAt;
  const { client, inserts, updates } = createSupabaseFixture([{
    id: tip.id,
    payload: tip,
    updated_at: updatedAt,
    deleted_at: null,
  }]);

  const merged = await syncStudyCollection(client, 'user-1', 'study_tips', [tip]);

  assert.deepEqual(inserts, []);
  assert.deepEqual(updates, []);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, tip.id);
  assert.equal(merged[0].content, tip.content);
});

test('conditionally updates a local item that is newer than its cloud row', async () => {
  storage.clear();
  const localTip = makeTip({ content: 'Updated locally.', updatedAt: '2026-01-03T00:00:00.000Z' });
  const cloudTip = makeTip({ content: 'Older cloud version.', updatedAt: '2026-01-02T00:00:00.000Z' });
  const cloudUpdatedAt = cloudTip.updatedAt ?? cloudTip.createdAt;
  const { client, inserts, updates } = createSupabaseFixture([{
    id: cloudTip.id,
    payload: cloudTip,
    updated_at: cloudUpdatedAt,
    deleted_at: null,
  }]);

  await syncStudyCollection(client, 'user-1', 'study_tips', [localTip]);

  assert.deepEqual(inserts, []);
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0].filters, { user_id: 'user-1', id: localTip.id, updated_at: cloudUpdatedAt });
  assert.equal(updates[0].row.payload?.content, 'Updated locally.');
});

test('does not rewrite a tombstone that is already synchronized', async () => {
  storage.clear();
  const deletedAt = '2026-01-04T00:00:00.000Z';
  storage.setItem(
    'fachee_sync_tombstones_user-1_study_tips',
    JSON.stringify({ 'tip-1': { deletedAt } }),
  );
  const { client, inserts, updates } = createSupabaseFixture([{
    id: 'tip-1',
    payload: null,
    updated_at: deletedAt,
    deleted_at: deletedAt,
  }]);

  const merged = await syncStudyCollection(client, 'user-1', 'study_tips', []);

  assert.deepEqual(inserts, []);
  assert.deepEqual(updates, []);
  assert.deepEqual(merged, []);
});

test('inserts new rows concurrently with a bounded number of writes', async () => {
  storage.clear();
  let inFlight = 0;
  let peak = 0;
  const { client, inserts, updates } = createSupabaseFixture([], async () => {
    peak = Math.max(peak, ++inFlight);
    await new Promise<void>((resolve) => setImmediate(resolve));
    inFlight--;
  });
  const tips = Array.from({ length: 20 }, (_, index) => makeTip({ id: `tip-${index}` }));

  const merged = await syncStudyCollection(client, 'user-1', 'study_tips', tips);

  assert.deepEqual(inserts.map((row) => row.id).sort(), tips.map((tip) => tip.id).sort());
  assert.ok(inserts.every((row) => row.user_id === 'user-1'));
  assert.deepEqual(updates, []);
  assert.equal(merged.length, tips.length);
  assert.ok(peak > 1 && peak <= 8, `expected 2–8 concurrent writes, saw ${peak}`);
});
