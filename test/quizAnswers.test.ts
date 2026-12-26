import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeMultipleChoiceAnswer } from '../src/utils/quizAnswers';

test('canonicalizes numeric answers with leading zeroes', () => {
  assert.equal(normalizeMultipleChoiceAnswer('01', ['No', 'Yes']), '1');
});

test('canonicalizes matching option text', () => {
  assert.equal(normalizeMultipleChoiceAnswer('yes', ['No', 'Yes']), '1');
});

test('rejects answers that do not identify an option', () => {
  assert.equal(normalizeMultipleChoiceAnswer('2', ['No', 'Yes']), null);
});
