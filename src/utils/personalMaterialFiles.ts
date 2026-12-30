import type { SupabaseClient } from '@supabase/supabase-js';
import type { FileAttachment, ReadingMaterial } from '../types';

export const PERSONAL_MATERIALS_BUCKET = 'personal-study-files';
export const PERSONAL_MATERIAL_MAX_BYTES = 30 * 1024 * 1024;
export const PERSONAL_MATERIAL_UPLOAD_TIMEOUT_MS = 5 * 60_000;
const attachmentArrays = ['photos', 'shortVideos', 'documents'] as const;
const completedUploads = new Map<string, Promise<string | null>>();
const UPLOAD_CACHE_TTL_MS = 10 * 60_000;

function objectPath(userId: string, materialId: string, attachmentId: string): string {
  const nonce = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return [userId, materialId, attachmentId, nonce].map((segment) => encodeURIComponent(segment)).join('/');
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

function createBoundedSignal(parent: AbortSignal | undefined, timeoutMs: number, message: string) {
  const controller = new AbortController();
  const abortFromParent = () => controller.abort(parent?.reason ?? new DOMException('Aborted', 'AbortError'));
  if (parent?.aborted) abortFromParent();
  else parent?.addEventListener('abort', abortFromParent, { once: true });
  const timeout = setTimeout(() => controller.abort(new DOMException(message, 'TimeoutError')), timeoutMs);
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timeout);
      parent?.removeEventListener('abort', abortFromParent);
    },
  };
}

async function isRetiredPath(client: SupabaseClient, path: string, signal?: AbortSignal): Promise<boolean> {
  const query = client.rpc('is_personal_material_file_retired', { p_path: path });
  const { data, error } = await raceAbort(Promise.resolve(signal ? query.abortSignal(signal) : query), signal);
  if (error) throw new Error('Could not check whether a personal study file is scheduled for removal: ' + error.message);
  return data === true;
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
    const retired = await isRetiredPath(client, ownedPath, signal);
    if (!retired) {
      const { data: exists, error } = await raceAbort(
        client.storage.from(PERSONAL_MATERIALS_BUCKET).exists(ownedPath), signal,
      );
      if (error && exists) throw new Error('Could not check ' + attachment.name + ' in private cloud storage: ' + error.message);
      if (exists) return attachment;
    }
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
      const retired = await isRetiredPath(client, cachedPath, signal);
      if (!retired) {
        const { data: exists, error } = await raceAbort(
          client.storage.from(PERSONAL_MATERIALS_BUCKET).exists(cachedPath), signal,
        );
        if (error && exists) throw new Error('Could not check ' + attachment.name + ' in private cloud storage: ' + error.message);
        if (exists) return { ...attachment, storage_path: cachedPath };
      }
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
  const uploadDeadline = createBoundedSignal(
    signal,
    PERSONAL_MATERIAL_UPLOAD_TIMEOUT_MS,
    'Personal study file upload exceeded its five-minute limit.',
  );
  try {
    return await Promise.all(materials.map(async (material) => {
      const attachments = await Promise.all(attachmentArrays.map(async (key) => {
        const files = material[key];
        return Promise.all(files.map((file) => uploadAttachment(client, userId, material.id, file, uploadDeadline.signal)));
      }));
      return { ...material, photos: attachments[0], shortVideos: attachments[1], documents: attachments[2] };
    }));
  } finally {
    uploadDeadline.dispose();
  }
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
  const dueBeforeClaim = [...byPath.values()].filter((entry) => entry.notBefore <= Date.now() && entry.path.startsWith(ownerPrefix));
  let claimedPaths: string[] = [];
  if (dueBeforeClaim.length) {
    try {
      const claim = client.rpc('claim_unreferenced_personal_material_files', {
        p_paths: dueBeforeClaim.map((entry) => entry.path),
      });
      const result = await raceAbort(Promise.resolve(signal ? claim.abortSignal(signal) : claim), signal);
      if (result.error) {
        console.warn('Could not claim personal-file removals; they will be retried.', result.error);
        persistPending();
        return;
      }
      claimedPaths = result.data ?? [];
    } catch (claimError) {
      persistPending();
      if (signal?.aborted) throw claimError;
      console.warn('Could not claim personal-file removals; they will be retried.', claimError);
      return;
    }
  }
  const claimedPathSet = new Set(claimedPaths);
  for (const entry of dueBeforeClaim) if (!claimedPathSet.has(entry.path)) byPath.delete(entry.path);
  const due = dueBeforeClaim.filter((entry) => claimedPathSet.has(entry.path));
  persistPending();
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
  const remaining = [...byPath.values()].filter((entry) => failed || !duePaths.has(entry.path));
  try {
    if (remaining.length) localStorage.setItem(storageKey, JSON.stringify(remaining));
    else localStorage.removeItem(storageKey);
  } catch (error) {
    console.warn('Could not save pending personal-file removals.', error);
  }
}
