import type { SupabaseClient } from '@supabase/supabase-js';
import type { FileAttachment, ReadingMaterial } from '../types';

export const PERSONAL_MATERIALS_BUCKET = 'personal-study-files';

const attachmentArrays = ['photos', 'shortVideos', 'documents'] as const;

function objectPath(userId: string, materialId: string, attachmentId: string): string {
  return [userId, materialId, attachmentId].map((segment) => encodeURIComponent(segment)).join('/');
}

async function uploadAttachment(
  client: SupabaseClient,
  userId: string,
  materialId: string,
  attachment: FileAttachment,
): Promise<FileAttachment> {
  if (attachment.storage_path || !attachment.dataUrl
    || (!attachment.dataUrl.startsWith('data:') && !attachment.dataUrl.startsWith('blob:'))) {
    return attachment;
  }

  const response = await fetch(attachment.dataUrl);
  if (!response.ok) throw new Error('Could not prepare ' + attachment.name + ' for cloud upload.');
  const blob = await response.blob();
  const path = objectPath(userId, materialId, attachment.id);
  const { error } = await client.storage.from(PERSONAL_MATERIALS_BUCKET).upload(path, blob, {
    contentType: blob.type || 'application/octet-stream',
    upsert: true,
  });
  if (error) throw new Error('Could not upload ' + attachment.name + ' to private cloud storage: ' + error.message);
  return { ...attachment, storage_path: path };
}

export async function uploadPersonalMaterialAttachments(
  client: SupabaseClient,
  userId: string,
  materials: ReadingMaterial[],
): Promise<ReadingMaterial[]> {
  return Promise.all(materials.map(async (material) => {
    const attachments = await Promise.all(attachmentArrays.map(async (key) => {
      const files = material[key];
      return Promise.all(files.map((file) => uploadAttachment(client, userId, material.id, file)));
    }));
    return {
      ...material,
      photos: attachments[0],
      shortVideos: attachments[1],
      documents: attachments[2],
    };
  }));
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result)
      : reject(new Error('The downloaded file could not be cached on this device.'));
    reader.onerror = () => reject(new Error('The downloaded file could not be cached on this device.'));
    reader.onabort = () => reject(new Error('Caching the downloaded file was cancelled.'));
    reader.readAsDataURL(blob);
  });
}

export async function downloadPersonalMaterialAttachment(
  client: SupabaseClient,
  attachment: FileAttachment,
): Promise<FileAttachment> {
  if (attachment.dataUrl) return attachment;
  if (!attachment.storage_path) {
    throw new Error('The original file "' + attachment.name + '" has no cloud copy. Open it on the device where it was added or re-upload it.');
  }

  const { data, error } = await client.storage
    .from(PERSONAL_MATERIALS_BUCKET)
    .download(attachment.storage_path);
  if (error) throw new Error('Could not download ' + attachment.name + ' from private cloud storage: ' + error.message);
  return { ...attachment, dataUrl: await blobToDataUrl(data) };
}
