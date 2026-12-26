import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { createDefaultGamification, registerStudyActivity } from '../src/utils/gamification';

beforeEach((t) => {
  const originalTimezone = process.env.TZ;
  process.env.TZ = 'America/Los_Angeles';
  t.after(() => {
    if (originalTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimezone;
  });
});

test('study streaks use local calendar days across UTC midnight', () => {
  const gamification = {
    ...createDefaultGamification('test-user'),
    currentStreakDays: 2,
    longestStreakDays: 4,
    lastStudyDate: '2026-01-01T10:00:00.000Z',
  };

  const sameLocalDay = registerStudyActivity(gamification, '2026-01-02T01:00:00.000Z');
  assert.deepEqual(sameLocalDay, gamification);

  const nextLocalDay = registerStudyActivity(gamification, '2026-01-03T01:00:00.000Z');
  assert.equal(nextLocalDay.currentStreakDays, 3);
  assert.equal(nextLocalDay.longestStreakDays, 4);
});

const dstCases = [
  // 00:15 PDT on March 9 minus 24 hours is 23:15 PST on March 7.
  { season: 'spring forward', before: '2026-03-09T06:45:00.000Z', after: '2026-03-09T07:15:00.000Z' },
  // 23:45 PST on November 1 minus 24 hours is 00:45 PDT on November 1.
  { season: 'fall back', before: '2026-11-01T06:45:00.000Z', after: '2026-11-02T07:45:00.000Z' },
];

for (const { season, before, after } of dstCases) {
  test(`the next local calendar day continues the streak after ${season}`, () => {
    const gamification = {
      ...createDefaultGamification('test-user'),
      currentStreakDays: 4,
      longestStreakDays: 4,
      lastStudyDate: before,
    };

    assert.deepEqual(registerStudyActivity(gamification, after), {
      ...gamification,
      lastStudyDate: after,
      currentStreakDays: 5,
      longestStreakDays: 5,
    });
  });
}

for (const [scenario, lastStudyDate] of [
  ['a missed local day', '2026-01-02T07:59:00.000Z'],
  ['an invalid saved timestamp', 'invalid'],
] as const) {
  test(`${scenario} starts a new streak without losing the record`, () => {
    const now = '2026-01-03T08:00:00.000Z';
    const gamification = {
      ...createDefaultGamification('test-user'),
      currentStreakDays: 4,
      longestStreakDays: 6,
      lastStudyDate,
    };

    assert.deepEqual(registerStudyActivity(gamification, now), {
      ...gamification,
      lastStudyDate: now,
      currentStreakDays: 1,
    });
  });
}
