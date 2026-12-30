import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReadingMaterial, StudyTip } from '../types';
import { removeUnreferencedPersonalMaterialFiles, uploadPersonalMaterialAttachments } from './personalMaterialFiles';

type SyncItem = ReadingMaterial | StudyTip;
type CollectionName = 'study_materials' | 'study_tips';
type CloudRow = { id: string; payload: SyncItem | null; updated_at: string; deleted_at: string | null };
type CloudUpsert = { id: string; user_id: string; payload: SyncItem | null; updated_at: string; deleted_at: string | null };
type Tombstone = { deletedAt: string; payload?: SyncItem };
type Tombstones = Record<string, Tombstone>;
export type StudySyncConflict = {
  id: string;
  collection: CollectionName;
  local: SyncItem;
  account: SyncItem;
  localUpdatedAt: string;
  accountUpdatedAt: string;
  newerSource: 'local' | 'account';
};

function itemTimestamp(item: SyncItem): number {
  const value = 'updatedAt' in item && item.updatedAt ? item.updatedAt : item.createdAt;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonicalize(entry)]),
    );
  }
  return value;
}

function cloudRowMatches(cloud: CloudRow | undefined, desired: CloudUpsert): boolean {
  if (!cloud) return false;
  return cloud.updated_at === desired.updated_at
    && cloud.deleted_at === desired.deleted_at
    && JSON.stringify(canonicalize(cloud.payload)) === JSON.stringify(canonicalize(desired.payload));
}

const MAX_CONCURRENT_WRITES = 8;
const METADATA_SYNC_TIMEOUT_MS = 15_000;

function withBoundedSignal(parent: AbortSignal | undefined, timeoutMs: number, message: string): AbortSignal {
  const controller = new AbortController();
  const abortFromParent = () => controller.abort(parent?.reason ?? new DOMException('Aborted', 'AbortError'));
  if (parent?.aborted) abortFromParent();
  else parent?.addEventListener('abort', abortFromParent, { once: true });
  setTimeout(() => controller.abort(new DOMException(message, 'TimeoutError')), timeoutMs);
  return controller.signal;
}

async function writeRowsWithOptimisticConcurrency(
  client: SupabaseClient,
  userId: string,
  collection: CollectionName,
  rows: CloudUpsert[],
  expectedRows: Map<string, CloudRow>,
  signal?: AbortSignal,
): Promise<Set<string>> {
  const changedIds = new Set<string>();
  const writeRow = async (row: CloudUpsert): Promise<boolean> => {
    const expected = expectedRows.get(row.id);
    if (!expected) {
      let insertQuery = client.from(collection).insert(row).select('id');
      if (signal) insertQuery = insertQuery.abortSignal(signal);
      const { data, error } = await insertQuery;
      if (error?.code === '23505') return true;
      if (error) throw new Error('Could not sync cloud ' + (collection === 'study_materials' ? 'materials' : 'tips') + ': ' + error.message);
      return !data?.length;
    }

    let updateQuery = client.from(collection)
      .update({ payload: row.payload, updated_at: row.updated_at, deleted_at: row.deleted_at })
      .eq('user_id', userId)
      .eq('id', row.id)
      .eq('updated_at', expected.updated_at)
      .select('id');
    if (signal) updateQuery = updateQuery.abortSignal(signal);
    const { data, error } = await updateQuery;
    if (error) {
      throw new Error('Could not sync cloud ' + (collection === 'study_materials' ? 'materials' : 'tips') + ': ' + error.message);
    }
    return !data?.length;
  };

  for (let index = 0; index < rows.length; index += MAX_CONCURRENT_WRITES) {
    signal?.throwIfAborted();
    const batch = rows.slice(index, index + MAX_CONCURRENT_WRITES);
    // Let in-flight writes settle before retrying or reporting a failure.
    const results = await Promise.allSettled(batch.map(writeRow));
    for (const [offset, result] of results.entries()) {
      if (result.status === 'rejected') throw result.reason;
      if (result.value) changedIds.add(batch[offset].id);
    }
  }
  return changedIds;
}

function readTombstones(userId: string, collection: CollectionName): Tombstones {
  try {
    const raw = localStorage.getItem(`fachee_sync_tombstones_${userId}_${collection}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string | Tombstone>;
    return Object.fromEntries(Object.entries(parsed).map(([id, value]) => [
      id,
      typeof value === 'string' ? { deletedAt: value } : value,
    ]));
  } catch (error) {
    console.error('Could not read study-data deletion records', error);
    throw new Error('Could not read pending sync changes. Your local study data was not uploaded.');
  }
}

export function recordStudyDeletion(userId: string, collection: CollectionName, id: string): void {
  const tombstones = readTombstones(userId, collection);
  tombstones[id] = { deletedAt: new Date().toISOString() };
  try {
    localStorage.setItem(`fachee_sync_tombstones_${userId}_${collection}`, JSON.stringify(tombstones));
  } catch (error) {
    console.error('Could not save a pending study-data deletion', error);
    throw new Error('Could not record the deletion for cloud sync. Please try again.');
  }
}

function withoutAttachmentData(item: SyncItem): SyncItem {
  if (!('photos' in item)) {
    const { voiceMessage: _voiceMessage, ...tip } = item;
    return tip;
  }
  const strip = (attachments: ReadingMaterial['photos']) => attachments.map(({ dataUrl, ...attachment }) => dataUrl && (dataUrl.startsWith('http://') || dataUrl.startsWith('https://')) ? { ...attachment, dataUrl } : attachment);
  return {
    ...item,
    photos: strip(item.photos),
    shortVideos: strip(item.shortVideos),
    documents: strip(item.documents),
  };
}

function withoutStoragePaths(item: SyncItem): SyncItem {
  if (!('photos' in item)) return item;
  const strip = (files: ReadingMaterial['photos']) => files.map(({ storage_path: _path, ...file }) => file);
  return { ...item, photos: strip(item.photos), shortVideos: strip(item.shortVideos), documents: strip(item.documents) };
}

function preserveLocalAttachmentData(cloudItem: SyncItem, localItem: SyncItem | undefined): SyncItem {
  if (!localItem) return cloudItem;
  if (!('photos' in cloudItem) && !('photos' in localItem)) {
    return { ...cloudItem, voiceMessage: localItem.voiceMessage };
  }
  if (!('photos' in cloudItem) || !('photos' in localItem)) return cloudItem;
  const restore = (cloudFiles: ReadingMaterial['photos'], localFiles: ReadingMaterial['photos']) =>
    cloudFiles.map((file) => {
      const localFile = localFiles.find((candidate) => candidate.id === file.id);
      return {
        ...file,
        ...(localFile?.dataUrl ? { dataUrl: localFile.dataUrl } : {}),
        ...(localFile?.storage_path || file.storage_path
          ? { storage_path: localFile?.storage_path || file.storage_path }
          : {}),
      };
    });
  return {
    ...cloudItem,
    photos: restore(cloudItem.photos, localItem.photos),
    shortVideos: restore(cloudItem.shortVideos, localItem.shortVideos),
    documents: restore(cloudItem.documents, localItem.documents),
  };
}

function keepOwnedStoragePaths(item: SyncItem, userId: string): SyncItem {
  if (!('photos' in item)) return item;
  const owner = encodeURIComponent(userId);
  const clean = (files: ReadingMaterial['photos']) => files.map((file) =>
    file.storage_path && file.storage_path.split('/')[0] !== owner
      ? { ...file, storage_path: undefined }
      : file,
  );
  return { ...item, photos: clean(item.photos), shortVideos: clean(item.shortVideos), documents: clean(item.documents) };
}

export function undoAppliedStudyConflict(
  conflict: StudySyncConflict,
  currentItem: ReadingMaterial,
): ReadingMaterial;
export function undoAppliedStudyConflict(
  conflict: StudySyncConflict,
  currentItem: StudyTip,
): StudyTip;
export function undoAppliedStudyConflict(
  conflict: StudySyncConflict,
  currentItem: SyncItem,
): SyncItem {
  if (conflict.newerSource !== 'account') {
    throw new Error('Only newer account changes can be undone from this update.');
  }
  if (currentItem.id !== conflict.id) {
    throw new Error('This sync update does not match the selected study item.');
  }

  const appliedVersion = preserveLocalAttachmentData(conflict.account, conflict.local);
  if (JSON.stringify(canonicalize(currentItem)) !== JSON.stringify(canonicalize(appliedVersion))) {
    throw new Error('This study item changed again, so the sync update can no longer be undone safely.');
  }

  const previousVersion = preserveLocalAttachmentData(conflict.local, conflict.local);
  if (('photos' in currentItem) !== ('photos' in previousVersion)) {
    throw new Error('The previous study-item version is incompatible, so this update cannot be undone safely.');
  }
  const accountTimestamp = Date.parse(conflict.accountUpdatedAt);
  const localTimestamp = Date.parse(conflict.localUpdatedAt);
  const undoTimestamp = Math.max(
    Date.now(),
    Number.isFinite(accountTimestamp) ? accountTimestamp : 0,
    Number.isFinite(localTimestamp) ? localTimestamp : 0,
  ) + 1;

  return { ...previousVersion, updatedAt: new Date(undoTimestamp).toISOString() };
}

export async function syncStudyCollection<T extends SyncItem>(
  client: SupabaseClient,
  userId: string,
  collection: CollectionName,
  localItems: T[],
  confirmAppliedConflicts?: (conflicts: StudySyncConflict[]) => Promise<boolean>,
  signal?: AbortSignal,
): Promise<T[]> {
  return syncStudyCollectionAttempt(client, userId, collection, localItems, confirmAppliedConflicts, signal);
}

async function syncStudyCollectionAttempt<T extends SyncItem>(
  client: SupabaseClient,
  userId: string,
  collection: CollectionName,
  localItems: T[],
  confirmAppliedConflicts?: (conflicts: StudySyncConflict[]) => Promise<boolean>,
  signal?: AbortSignal,
  retryCount = 0,
  priorConflicts: StudySyncConflict[] = [],
): Promise<T[]> {
  const parentSignal = signal;
  if (collection === 'study_materials') {
    localItems = await uploadPersonalMaterialAttachments(
      client, userId, localItems as ReadingMaterial[], signal,
    ) as T[];
  }
  signal = withBoundedSignal(parentSignal, METADATA_SYNC_TIMEOUT_MS, 'Cloud metadata sync exceeded its fifteen-second limit.');

  const query = client
    .from(collection)
    .select('id,payload,updated_at,deleted_at')
  const { data, error } = await (signal ? query.abortSignal(signal) : query)
    .eq('user_id', userId);
  if (error) {
    // Handle missing deleted_at column (migration not applied)
    if (error.message?.includes('deleted_at')) {
      throw new Error(
        'Cloud sync needs attention: the database table is missing a required column. ' +
        'Please run the pending migration to add the deleted_at column to study_materials and study_tips tables.'
      );
    }
    throw new Error(`Could not load cloud ${collection === 'study_materials' ? 'materials' : 'tips'}: ${error.message}`);
  }

  const cloudRows = (data ?? []) as CloudRow[];
  const tombstones = readTombstones(userId, collection);
  const localById = new Map(localItems.map((item) => [item.id, item]));
  const cloudById = new Map(cloudRows.map((row) => [row.id, row]));
  const detectedConflicts: StudySyncConflict[] = localItems.flatMap((item): StudySyncConflict[] => {
    const cloud = cloudById.get(item.id);
    if (!cloud?.payload
      || JSON.stringify(canonicalize(withoutStoragePaths(cloud.payload))) === JSON.stringify(canonicalize(withoutStoragePaths(withoutAttachmentData(item))))) {
      return [];
    }
    return [{
      id: item.id,
      collection,
      local: item,
      account: cloud.payload,
      localUpdatedAt: itemTimestamp(item) ? new Date(itemTimestamp(item)).toISOString() : item.createdAt,
      accountUpdatedAt: cloud.updated_at,
      newerSource: Date.parse(cloud.updated_at) >= itemTimestamp(item) ? 'account' : 'local',
    }];
  });
  const detectedConflictKeys = new Set(detectedConflicts.map((conflict) => `${conflict.collection}:${conflict.id}`));
  const conflicts = [
    ...priorConflicts.filter((conflict) => !detectedConflictKeys.has(`${conflict.collection}:${conflict.id}`)),
    ...detectedConflicts,
  ];
  const ids = new Set([...localById.keys(), ...cloudById.keys(), ...Object.keys(tombstones)]);
  const upserts: CloudUpsert[] = [];
  const merged: T[] = [];

  for (const id of ids) {
    const local = localById.get(id);
    const cloud = cloudById.get(id);
    const tombstone = tombstones[id];
    const deletedAt = tombstone?.deletedAt;
    if (deletedAt && (!cloud || Date.parse(deletedAt) >= Date.parse(cloud.updated_at))) {
      const tombstoneRow: CloudUpsert = {
        id,
        user_id: userId,
        payload: cloud?.payload ?? tombstone.payload ?? null,
        updated_at: deletedAt,
        deleted_at: deletedAt,
      };
      if (!cloudRowMatches(cloud, tombstoneRow)) upserts.push(tombstoneRow);
      continue;
    }

    if (cloud?.deleted_at && (!local || Date.parse(cloud.deleted_at) >= itemTimestamp(local))) {
      tombstones[id] = { deletedAt: cloud.deleted_at, payload: cloud.payload };
      continue;
    }

    if (cloud && !cloud.deleted_at && !cloud.payload) {
      throw new Error(`Cloud ${collection === 'study_materials' ? 'material' : 'tip'} ${id} has no payload. Restore it from a backup before syncing.`);
    }
    const cloudIsNewer = Boolean(cloud && (!local || Date.parse(cloud.updated_at) >= itemTimestamp(local)));
    const winner = cloudIsNewer ? cloud!.payload : local ?? cloud?.payload;
    if (!winner) continue;
    const payload = keepOwnedStoragePaths(preserveLocalAttachmentData(winner, local), userId);
    const timestamp = cloudIsNewer ? cloud!.updated_at : new Date(itemTimestamp(winner) || Date.now()).toISOString();
    const activeRow: CloudUpsert = {
      id,
      user_id: userId,
      payload: withoutAttachmentData(payload),
      updated_at: timestamp,
      deleted_at: null,
    };
    if (!cloudRowMatches(cloud, activeRow)) upserts.push(activeRow);
    merged.push(payload as T);
    if (deletedAt) delete tombstones[id];
  }

  const expectedRows = new Map(cloudRows.map((row) => [row.id, row]));
  const changedIds = upserts.length
    ? await writeRowsWithOptimisticConcurrency(client, userId, collection, upserts, expectedRows, signal)
    : new Set<string>();
  if (changedIds.size) {
    if (retryCount >= 3) {
      const latestQuery = client.from(collection)
        .select('id,payload,updated_at,deleted_at')
        .in('id', [...changedIds])
        .eq('user_id', userId);
      const { error: latestError } = await (signal ? latestQuery.abortSignal(signal) : latestQuery);
      if (latestError) throw new Error('Could not reload the latest cloud state: ' + latestError.message);
      throw new Error('Cloud ' + (collection === 'study_materials' ? 'materials' : 'tips') + ' changed repeatedly during sync. The latest remote state was reloaded; retry to review the current version.');
    }
    // Re-enter with the latest remote rows so timestamp-based conflict resolution
    // chooses a winner before another conditional write is attempted.
    return syncStudyCollectionAttempt(
      client, userId, collection, localItems, confirmAppliedConflicts, parentSignal, retryCount + 1, conflicts,
    );
  }
  for (const row of upserts) expectedRows.set(row.id, row);
  if (conflicts.length && confirmAppliedConflicts && !await confirmAppliedConflicts(conflicts)) {
    const rollbackTimestamp = new Date().toISOString();
    const rollbackRows = conflicts.map((conflict) => {
      const localIsNewer = Date.parse(conflict.localUpdatedAt) > Date.parse(conflict.accountUpdatedAt);
      const previousVersion = localIsNewer ? conflict.account : conflict.local;
      return {
        id: conflict.id,
        user_id: userId,
        payload: withoutAttachmentData(preserveLocalAttachmentData(previousVersion, conflict.local)),
        updated_at: rollbackTimestamp,
        deleted_at: null,
      };
    });
    const rollbackChangedIds = await writeRowsWithOptimisticConcurrency(
      client, userId, collection, rollbackRows, expectedRows, signal,
    );
    if (rollbackChangedIds.size) {
      // The rollback was based on an older snapshot. Reload before returning an
      // error so no stale rollback can replace the newer remote edit.
      const latestQuery = client.from(collection)
        .select('id,payload,updated_at,deleted_at')
        .in('id', [...rollbackChangedIds])
        .eq('user_id', userId);
      const { error: latestError } = await (signal ? latestQuery.abortSignal(signal) : latestQuery);
      if (latestError) {
        throw new Error('Could not discard the synced changes safely: ' + latestError.message);
      }
      throw new Error('Cloud data changed while declining a sync update. Your rollback was not applied over the newer edit; retry sync to review the latest version.');
    }
    const previousById = new Map(rollbackRows.map((row) => [row.id, row.payload]));
    for (let index = merged.length - 1; index >= 0; index -= 1) {
      const previous = previousById.get(merged[index].id);
      if (previous) merged[index] = previous as T;
    }
  }
  if (collection === 'study_materials') {
    const pathsIn = (item: SyncItem | null): string[] => item && 'photos' in item
      ? [...item.photos, ...item.shortVideos, ...item.documents]
        .flatMap((attachment) => attachment.storage_path ? [attachment.storage_path] : [])
      : [];
    const previousPaths = cloudRows.flatMap((row) => pathsIn(row.payload));
    const livePaths = new Set([...expectedRows.values()]
      .filter((row) => !row.deleted_at)
      .flatMap((row) => pathsIn(row.payload)));
    for (const item of merged) for (const path of pathsIn(item)) livePaths.add(path);
    const cleanupSignal = withBoundedSignal(parentSignal, METADATA_SYNC_TIMEOUT_MS, 'Personal-file cleanup exceeded its fifteen-second limit.');
    await removeUnreferencedPersonalMaterialFiles(client, userId, previousPaths, livePaths, cleanupSignal);
  }
  try {
    localStorage.setItem(`fachee_sync_tombstones_${userId}_${collection}`, JSON.stringify(tombstones));
  } catch (error) {
    console.error('Could not update synced deletion records', error);
    throw new Error('Study data synced, but local sync state could not be updated. Please reload and retry.');
  }
  return merged;
}
