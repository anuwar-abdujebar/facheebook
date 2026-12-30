import type { SupabaseClient } from '@supabase/supabase-js';
import type { FileAttachment, ReadingMaterial } from '../types';

export const PERSONAL_MATERIALS_BUCKET = 'personal-study-files';
export const PERSONAL_MATERIAL_MAX_BYTES = 30 * 1024 * 1024;
const attachmentArrays = ['photos', 'shortVideos', 'documents'] as const;
const completedUploads = new Map<string, Promise<string | null>>();
const UPLOAD_CACHE_TTL_MS = 10 * 60_000;

function objectPath(userId: string, materialId: string, attachmentId: string): string {
  return [userId, materialId, attachmentId].map((segment) => encodeURIComponent(segment)).join('/');
}

function pathBelongsToUser(path: string, userId: string): boolean {
  return path.split('/')[0] === encodeURIComponent(userId);
}

function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
  return new Promise((resolve, reject) => {
    const cleanup = () => signal.removeEventListener('abort', abortHandler);
    let abortHandler: () => void = () => {};
    abortHandler = () => { cleanup(); reject(signal.reason ?? new DOMException('Aborted', 'AbortError')); };
    signal.addEventListener('abort', abortHandler, { once: true });
    promise.then((value) => { cleanup(); resolve(value); }, (error) => { cleanup(); reject(error); });
  });
}

async function uploadAttachment(
  client: SupabaseClient,
  userId: string,
  materialId: string,
  attachment: FileAttachment,
  signal?: AbortSignal,
): Promise<FileAttachment> {
  const ownedPath = attachment.storage_path && pathBelongsToUser(attachment.storage_path, userId)
    ? attachment.storage_path : undefined;
  const canUpload = Boolean(attachment.dataUrl && (attachment.dataUrl.startsWith('data:') || attachment.dataUrl.startsWith('blob:')));
  const path = objectPath(userId, materialId, attachment.id);
  const key = `${userId}:${materialId}:${attachment.id}:${attachment.dataUrl}`;

  if (ownedPath) {
    const { data: exists, error } = await raceAbort(
      client.storage.from(PERSONAL_MATERIALS_BUCKET).exists(ownedPath), signal,
    );
    if (error && exists) throw new Error('Could not check ' + attachment.name + ' in private cloud storage: ' + error.message);
    if (exists) return attachment;
    completedUploads.delete(key);
  }
  if (!canUpload) {
    return attachment.storage_path ? { ...attachment, storage_path: undefined } : attachment;
  }

  let upload = completedUploads.get(key);
  if (upload) {
    const cachedPath = await raceAbort(upload, signal);
    if (cachedPath === null) return { ...attachment, storage_path: undefined };
    if (cachedPath) {
      const { data: exists, error } = await raceAbort(
        client.storage.from(PERSONAL_MATERIALS_BUCKET).exists(cachedPath), signal,
      );
      if (error && exists) throw new Error('Could not check ' + attachment.name + ' in private cloud storage: ' + error.message);
      if (exists) return { ...attachment, storage_path: cachedPath };
    }
    if (completedUploads.get(key) === upload) completedUploads.delete(key);
    upload = undefined;
  }
  if (!upload) {
    upload = (async () => {
      const response = await fetch(attachment.dataUrl!, signal ? { signal } : undefined);
      if (!response.ok) throw new Error('Could not prepare ' + attachment.name + ' for cloud upload.');
      const blob = await response.blob();
      if (blob.size > PERSONAL_MATERIAL_MAX_BYTES) return null;
      const { error } = await client.storage.from(PERSONAL_MATERIALS_BUCKET).upload(path, blob, {
        contentType: blob.type || 'application/octet-stream',
        upsert: true,
      });
      if (error) throw new Error('Could not upload ' + attachment.name + ' to private cloud storage: ' + error.message);
      return path;
    })();
    completedUploads.set(key, upload);
    void upload.catch(() => { if (completedUploads.get(key) === upload) completedUploads.delete(key); });
    void upload.then(() => {
      setTimeout(() => { if (completedUploads.get(key) === upload) completedUploads.delete(key); }, UPLOAD_CACHE_TTL_MS);
    }, () => undefined);
  }
  const uploadedPath = await raceAbort(upload, signal);
  return uploadedPath ? { ...attachment, storage_path: uploadedPath } : { ...attachment, storage_path: undefined };
}

export async function uploadPersonalMaterialAttachments(
  client: SupabaseClient,
  userId: string,
  materials: ReadingMaterial[],
  signal?: AbortSignal,
): Promise<ReadingMaterial[]> {
  return Promise.all(materials.map(async (material) => {
    const attachments = await Promise.all(attachmentArrays.map(async (key) => {
      const files = material[key];
      return Promise.all(files.map((file) => uploadAttachment(client, userId, material.id, file, signal)));
    }));
    return { ...material, photos: attachments[0], shortVideos: attachments[1], documents: attachments[2] };
  }));
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('The downloaded file could not be cached on this device.'));
    reader.onerror = () => reject(new Error('The downloaded file could not be cached on this device.'));
    reader.onabort = () => reject(new Error('Caching the downloaded file was cancelled.'));
    reader.readAsDataURL(blob);
  });
}

export async function downloadPersonalMaterialAttachment(client: SupabaseClient, attachment: FileAttachment): Promise<FileAttachment> {
  if (attachment.dataUrl) return attachment;
  if (!attachment.storage_path) throw new Error('The original file "' + attachment.name + '" has no cloud copy. Open it on the device where it was added or re-upload it.');
  const { data, error } = await client.storage.from(PERSONAL_MATERIALS_BUCKET).download(attachment.storage_path);
  if (error) throw new Error('Could not download ' + attachment.name + ' from private cloud storage: ' + error.message);
  return { ...attachment, dataUrl: await blobToDataUrl(data) };
}

export async function removeUnreferencedPersonalMaterialFiles(
  client: SupabaseClient,
  userId: string,
  candidatePaths: string[],
  livePaths: Set<string>,
  signal?: AbortSignal,
): Promise<void> {
  const storageKey = `fachee_pending_material_file_removals_${userId}`;
  const ownerPrefix = encodeURIComponent(userId) + '/';
  let pending: Array<{ path: string; notBefore: number }> = [];
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) pending = JSON.parse(raw) as Array<{ path: string; notBefore: number }>;
  } catch (error) {
    console.warn('Could not read pending personal-file removals.', error);
    return;
  }
  if (!Array.isArray(pending)) pending = [];
  const byPath = new Map(pending
    .filter((entry): entry is { path: string; notBefore: number } => Boolean(entry && typeof entry.path === 'string' && Number.isFinite(entry.notBefore)))
    .map((entry) => [entry.path, entry]));
  for (const path of candidatePaths) {
    if (path.startsWith(ownerPrefix) && !livePaths.has(path) && !byPath.has(path)) {
      byPath.set(path, { path, notBefore: Date.now() + 60_000 });
    }
  }
  const persistPending = () => {
    const entries = [...byPath.values()].filter((entry) => !livePaths.has(entry.path));
    try {
      if (entries.length) localStorage.setItem(storageKey, JSON.stringify(entries));
      else localStorage.removeItem(storageKey);
    } catch (error) { console.warn('Could not save pending personal-file removals.', error); }
  };
  for (const path of livePaths) byPath.delete(path);
  persistPending();
  const dueBeforeVerification = [...byPath.values()].filter((entry) => entry.notBefore <= Date.now() && entry.path.startsWith(ownerPrefix));
  const verifiedLivePaths = new Set(livePaths);
  if (dueBeforeVerification.length) {
    let data: Array<{ payload: unknown; deleted_at: string | null }> | null = null;
    let error: { message: string } | null = null;
    try {
      const query = client.from('study_materials').select('payload,deleted_at').eq('user_id', userId);
      const result = await raceAbort(Promise.resolve(signal ? query.abortSignal(signal) : query), signal);
      data = result.data;
      error = result.error;
    } catch (queryError) {
      persistPending();
      if (signal?.aborted) throw queryError;
      console.warn('Could not verify personal-file references; removals will be retried.', queryError);
      return;
    }
    if (error) {
      console.warn('Could not verify personal-file references; removals will be retried.', error);
      persistPending();
      return;
    }
    for (const row of data ?? []) {
      if (row.deleted_at || !row.payload || typeof row.payload !== 'object') continue;
      const material = row.payload as ReadingMaterial;
      for (const file of [...(material.photos ?? []), ...(material.shortVideos ?? []), ...(material.documents ?? [])]) {
        if (file.storage_path) verifiedLivePaths.add(file.storage_path);
      }
    }
  }
  const due = dueBeforeVerification.filter((entry) => !verifiedLivePaths.has(entry.path));
  let failed = false;
  if (due.length) {
    try {
      const removal = client.storage.from(PERSONAL_MATERIALS_BUCKET).remove(due.map((entry) => entry.path));
      const { error } = await raceAbort(removal, signal);
      failed = Boolean(error);
      if (error) console.warn('Could not remove unreferenced personal study files; they will be retried.', error);
    } catch (error) {
      failed = true;
      if (signal?.aborted) {
        persistPending();
        throw error;
      }
      console.warn('Could not remove unreferenced personal study files; they will be retried.', error);
    }
  }
  const duePaths = new Set(due.map((entry) => entry.path));
  const remaining = [...byPath.values()].filter((entry) => !verifiedLivePaths.has(entry.path) && (failed || !duePaths.has(entry.path)));
  try {
    if (remaining.length) localStorage.setItem(storageKey, JSON.stringify(remaining));
    else localStorage.removeItem(storageKey);
  } catch (error) {
    console.warn('Could not save pending personal-file removals.', error);
  }
}
