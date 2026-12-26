import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultGamification, registerStudyActivity } from '../src/utils/gamification';

test('study streaks use local calendar days across UTC midnight', () => {
  const originalTimezone = process.env.TZ;
  process.env.TZ = 'America/Los_Angeles';

  try {
    const gamification = {
      ...createDefaultGamification('test-user'),
      currentStreakDays: 2,
      longestStreakDays: 4,
      lastStudyDate: '2026-01-01T10:00:00.000Z',
    };

    const sameLocalDay = registerStudyActivity(gamification, '2026-01-02T01:00:00.000Z');
    assert.equal(sameLocalDay.currentStreakDays, 2);

    const nextLocalDay = registerStudyActivity(gamification, '2026-01-03T01:00:00.000Z');
    assert.equal(nextLocalDay.currentStreakDays, 3);
  } finally {
    if (originalTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimezone;
  }
});
