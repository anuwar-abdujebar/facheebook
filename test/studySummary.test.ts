import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildStudySummaryRequestFields,
  STUDY_SUMMARY_DESCRIPTION_LIMIT,
  STUDY_SUMMARY_NOTES_LIMIT,
} from '../src/utils/studySummary';

test('summary request text stays within endpoint limits and keeps the selected filename', () => {
  const fields = buildStudySummaryRequestFields({
    title: 'Cell biology',
    subject: 'Biology',
    description: 'd'.repeat(STUDY_SUMMARY_DESCRIPTION_LIMIT),
    notes: 'n'.repeat(STUDY_SUMMARY_NOTES_LIMIT - 8),
    fileName: 'lesson-notes.pdf',
    fileText: 'document text',
  });

  assert.ok(fields.description.length <= STUDY_SUMMARY_DESCRIPTION_LIMIT);
  assert.ok(fields.notes.length <= STUDY_SUMMARY_NOTES_LIMIT);
  assert.ok(fields.description.includes('Attached file: lesson-notes.pdf'));
  assert.equal(fields.hasDocumentText, true);
  assert.equal(fields.includesDocumentText, true);
  assert.equal(fields.truncated, true);
});

test('summary request reports when the notes budget leaves no room for document text', () => {
  const fields = buildStudySummaryRequestFields({
    title: 'Cell biology',
    subject: 'Biology',
    description: '',
    notes: 'n'.repeat(STUDY_SUMMARY_NOTES_LIMIT),
    fileName: 'lesson-notes.pdf',
    fileText: 'document text',
  });

  assert.equal(fields.notes.length, STUDY_SUMMARY_NOTES_LIMIT);
  assert.equal(fields.hasDocumentText, true);
  assert.equal(fields.includesDocumentText, false);
  assert.equal(fields.truncated, true);
});

test('summary request does not claim document text was included when none is available', () => {
  const fields = buildStudySummaryRequestFields({
    title: 'Cell biology',
    subject: 'Biology',
    description: 'Cell structures',
    notes: 'Saved class notes',
    fileName: 'lesson-notes.pdf',
  });

  assert.equal(fields.hasDocumentText, false);
  assert.equal(fields.includesDocumentText, false);
  assert.equal(fields.truncated, false);
});
