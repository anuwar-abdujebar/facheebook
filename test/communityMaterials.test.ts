import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadCommunityMaterials } from '../src/utils/communityMaterials';

function attachment(id: string, materialId: string) {
  return {
    id,
    material_id: materialId,
    name: `${id}.pdf`,
    mime_type: 'application/pdf',
    media_kind: 'document',
    size_bytes: 100,
    object_path: `${materialId}/${id}.pdf`,
  };
}

type SigningResult = { data: { signedUrl: string }; error: null } | { data: null; error: Error };

function createClient(
  attachments: ReturnType<typeof attachment>[],
  sign: (path: string) => Promise<SigningResult>,
  attachmentQueryError: Error | null = null,
): SupabaseClient {
  const rows = {
    community_materials: ['first', 'second', 'empty'].map((id) => ({
      id,
      title: `Notes for ${id}`,
      owner_id: 'author',
      subject: 'Math',
      summary: 'Study notes',
      source_url: null,
      video_links: [],
      tags: [],
      status: 'approved',
      moderation_note: null,
      created_at: '2026-04-01T00:00:00.000Z',
    })),
    community_material_attachments: attachments,
    community_material_likes: [{ material_id: 'first', user_id: 'reader' }],
    community_material_comments: [],
  };

  return {
    from: (table: keyof typeof rows) => {
      assert.ok(Object.hasOwn(rows, table));
      const result = Promise.resolve({
        data: rows[table],
        error: table === 'community_material_attachments' ? attachmentQueryError : null,
      });
      return {
        select: () => ({
          order: () => result,
          in: () => Object.assign(result, { order: () => result }),
        }),
      };
    },
    storage: {
      from: () => ({ createSignedUrl: sign }),
    },
  } as unknown as SupabaseClient;
}

test('attachment signing failures are counted per material while successful files and cards remain available', async (t) => {
  t.mock.method(console, 'error', () => {});
  const client = createClient([
    attachment('readable', 'first'),
    attachment('missing', 'first'),
    attachment('offline', 'first'),
    attachment('healthy', 'second'),
  ], async (path) => {
    if (path === 'first/missing.pdf') return { data: null, error: new Error('Object missing') };
    if (path === 'first/offline.pdf') throw new Error('Storage offline');
    return { data: { signedUrl: `https://example.test/${path}` }, error: null };
  });

  const feed = await loadCommunityMaterials(client, 'reader');
  assert.deepEqual(feed.map(({ id, attachments, unavailableAttachments }) => ({
    id,
    files: attachments.map(({ id, signedUrl }) => [id, signedUrl]),
    unavailableAttachments,
  })), [
    { id: 'first', files: [['readable', 'https://example.test/first/readable.pdf']], unavailableAttachments: 2 },
    { id: 'second', files: [['healthy', 'https://example.test/second/healthy.pdf']], unavailableAttachments: 0 },
    { id: 'empty', files: [], unavailableAttachments: 0 },
  ]);
  assert.equal(feed[0].userLiked, true);
});

test('a material remains visible when all its attachment URLs are unavailable', async (t) => {
  t.mock.method(console, 'error', () => {});
  const client = createClient([attachment('missing', 'first')], async () => ({
    data: null,
    error: new Error('Object missing'),
  }));

  const [first] = await loadCommunityMaterials(client, 'reader');
  assert.equal(first.title, 'Notes for first');
  assert.deepEqual(first.attachments, []);
  assert.equal(first.unavailableAttachments, 1);
});

test('failure to query attachment metadata still rejects the feed', async () => {
  const queryError = new Error('Could not load attachment rows');
  const client = createClient([attachment('readable', 'first')], async () => {
    assert.fail('Signing should not begin after an attachment query error');
  }, queryError);

  await assert.rejects(loadCommunityMaterials(client, 'reader'), (error) => error === queryError);
});
