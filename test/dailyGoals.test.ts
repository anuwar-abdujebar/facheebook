import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import type { DailyStudyGoal } from '../src/types';
import { loadDailyGoal, saveDailyGoal } from '../src/utils/dailyGoals';

const localKey = 'fachee_daily_study_goal';
const today = '2026-04-02';
const yesterday = '2026-04-01';

function makeGoal(overrides: Partial<DailyStudyGoal> = {}): DailyStudyGoal {
  return {
    date: today,
    targetPages: 40,
    pagesCompleted: 12,
    targetMaterials: 3,
    materialsReviewedIds: ['material-1'],
    streakDays: 2,
    history: {},
    ...overrides,
  };
}

const values = new Map<string, string>();

beforeEach((t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 3, 2, 12) });
  values.clear();
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  });
  t.after(() => {
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
});

test('daily goals are stored separately for each scope', () => {
  const goal = makeGoal();
  saveDailyGoal(goal, 'account_alice');

  assert.deepEqual(loadDailyGoal('account_alice'), goal);
  assert.equal(loadDailyGoal('account_bob').pagesCompleted, 0);
  assert.equal(loadDailyGoal().pagesCompleted, 0);
});

test('default and explicit local scopes share the legacy storage key', () => {
  const legacyGoal = makeGoal({ pagesCompleted: 9 });
  values.set(localKey, JSON.stringify(legacyGoal));

  assert.deepEqual(loadDailyGoal(), legacyGoal);
  assert.deepEqual(loadDailyGoal('local'), legacyGoal);
  assert.equal(loadDailyGoal('account_alice').pagesCompleted, 0);

  const updatedGoal = makeGoal({ pagesCompleted: 21 });
  saveDailyGoal(updatedGoal, 'local');
  assert.deepEqual(JSON.parse(values.get(localKey)!), updatedGoal);
  assert.deepEqual(loadDailyGoal(), updatedGoal);
});

test('account rollover archives yesterday and writes back only to the originating account', () => {
  const local = makeGoal({ pagesCompleted: 5 });
  const bob = makeGoal({ pagesCompleted: 7 });
  saveDailyGoal(local);
  saveDailyGoal(bob, 'account_bob');
  saveDailyGoal(makeGoal({
    date: yesterday,
    pagesCompleted: 40,
    lastAchievedDate: yesterday,
  }), 'account_alice');

  const rolled = loadDailyGoal('account_alice');
  assert.deepEqual(rolled, makeGoal({
    pagesCompleted: 0,
    materialsReviewedIds: [],
    lastAchievedDate: yesterday,
    history: {
      [yesterday]: { pages: 40, targetPages: 40, materialsCount: 1, targetMaterials: 3, achieved: true },
    },
  }));

  // Inspect the stored value so a second load cannot mask a missing rollover write.
  assert.deepEqual(JSON.parse(values.get(`${localKey}_account_alice`)!), rolled);
  assert.deepEqual(loadDailyGoal(), local);
  assert.deepEqual(loadDailyGoal('account_bob'), bob);
});
