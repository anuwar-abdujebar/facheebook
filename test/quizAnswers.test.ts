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

test('accepts index zero and the last index, even when option labels are numeric', () => {
  const options = ['2', '4', '6'];
  assert.equal(normalizeMultipleChoiceAnswer('0', options), '0');
  assert.equal(normalizeMultipleChoiceAnswer('2', options), '2');
});

test('rejects malformed numeric indexes and unmatched labels', () => {
  for (const answer of ['', '-1', '1.5', '1e0', '9'.repeat(400), 'Maybe']) {
    assert.equal(normalizeMultipleChoiceAnswer(answer, ['No', 'Yes']), null, JSON.stringify(answer));
  }
});

test('rejects an index when no choices are available', () => {
  assert.equal(normalizeMultipleChoiceAnswer('0', []), null);
});
