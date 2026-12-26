import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('../smoke-scripts/quiz-wait.js', import.meta.url), 'utf8');

async function waitForQuiz(...screens: [string, ...string[]]) {
  let elapsed = 0;
  let screen = -1;
  return await runInNewContext(`(${script})()`, {
    Date: { now: () => elapsed },
    document: { body: { get innerText() { return screens[Math.min(screen, screens.length - 1)]; } } },
    setTimeout(resolve: () => void, delay: number) {
      elapsed += delay;
      screen++;
      resolve();
    },
  }) as { ok: boolean; elapsed: number; sample: string };
}

test('the smoke poll waits through generic and error text until the quiz renders', async () => {
  const question = 'QUESTION\n12 of 15';
  const result = await waitForQuiz('Submit', 'Try again', 'Question 1', question);

  assert.equal(result.ok, true);
  assert.equal(result.sample, question);
});

test('an error screen that never becomes a quiz times out', async () => {
  const screen = 'Could not generate. Try again.';
  const result = await waitForQuiz(screen);

  assert.equal(result.ok, false);
  assert.equal(result.elapsed, 100_000);
  assert.equal(result.sample, screen);
});

for (const screen of ['Next question', 'Check Answer', 'Session complete', 'Play again', 'Generate another', 'New quiz']) {
  test(`the smoke poll recognizes quiz UI text: ${screen}`, async () => {
    assert.equal((await waitForQuiz(screen)).ok, true);
  });
}
