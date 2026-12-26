import assert from 'node:assert/strict';
import test from 'node:test';
import type { DailyStudyGoal } from '../src/types';
import { getTodayDateString, loadDailyGoal, saveDailyGoal } from '../src/utils/dailyGoals';

test('daily goals are stored separately for each scope', () => {
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  });

  try {
    const goal: DailyStudyGoal = {
      date: getTodayDateString(),
      targetPages: 40,
      pagesCompleted: 12,
      targetMaterials: 3,
      materialsReviewedIds: ['material-1'],
      streakDays: 2,
      history: {},
    };

    saveDailyGoal(goal, 'account_alice');

    assert.deepEqual(loadDailyGoal('account_alice'), goal);
    assert.equal(loadDailyGoal('account_bob').pagesCompleted, 0);
    assert.equal(loadDailyGoal().pagesCompleted, 0);
  } finally {
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
