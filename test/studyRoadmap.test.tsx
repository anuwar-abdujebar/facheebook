import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StudyRoadmap } from '../src/components/StudyRoadmap';
import type { ReadingMaterial } from '../src/types';

const timestamp = '2026-04-01T00:00:00.000Z';
const materials: ReadingMaterial[] = [
  { id: 'first', title: 'Syllabus Notes' },
  { id: 'second', title: 'Practice Questions' },
  { id: 'third', title: 'Revision Guide' },
].map((item) => ({
  ...item,
  subject: 'Math',
  author: 'Student',
  description: '',
  status: 'to_read',
  priority: 'medium',
  rating: 0,
  totalPages: 10,
  pagesRead: 0,
  tags: [],
  keyTakeaways: [],
  photos: [],
  videoLinks: [],
  shortVideos: [],
  documents: [],
  createdAt: timestamp,
  updatedAt: timestamp,
}));

function visibleTitles(t: TestContext, order: Record<string, unknown>): string[] {
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => JSON.stringify(order) },
  });
  t.after(() => {
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });

  const markup = renderToStaticMarkup(
    <StudyRoadmap
      materials={materials}
      onOpenMaterial={() => {}}
      onUpdateStatus={() => {}}
      onStartTimer={() => {}}
    />,
  );
  return [...markup.matchAll(/>(Syllabus Notes|Practice Questions|Revision Guide)</g)].map((match) => match[1]);
}

for (const [scenario, order] of [
  ['missing', {}],
  ['empty', { Math: [] }],
  ['saved as a string', { Math: 'second' }],
  ['saved as an array-like object', { Math: { 0: 'second', length: 1 } }],
] as const) {
  test(`a subject order that is ${scenario} preserves the supplied material order`, (t) => {
    assert.deepEqual(visibleTitles(t, order), ['Syllabus Notes', 'Practice Questions', 'Revision Guide']);
  });
}

test('valid custom order takes precedence and new materials follow it', (t) => {
  assert.deepEqual(
    visibleTitles(t, { Math: ['second', 'deleted-id', 'first'] }),
    ['Practice Questions', 'Syllabus Notes', 'Revision Guide'],
  );
});
