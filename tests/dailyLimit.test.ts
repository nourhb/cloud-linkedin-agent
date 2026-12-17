import { describe, expect, it } from 'vitest';
import { countPublishedOnLocalDay, localDayKey, shouldSkipForMinimumInterval } from '../src/workflow.js';
import type { StoredPost } from '../src/types.js';

function post(publishedAt: string): StoredPost {
  return {
    id: 'p1',
    topic: 'Object storage explained',
    category: 'Cloud Computing',
    contentType: 'technical_explanation',
    difficulty: 'beginner',
    content: 'x',
    hook: 'x',
    hashtags: [],
    keywords: [],
    generatedAt: publishedAt,
    publishedAt,
    status: 'published',
    contentHash: 'h',
  };
}

describe('daily post limit', () => {
  it('formats the calendar day in the configured timezone', () => {
    expect(localDayKey(new Date('2026-09-30T02:00:00Z'), 'America/Toronto')).toBe('2026-09-29');
    expect(localDayKey(new Date('2026-09-30T14:00:00Z'), 'America/Toronto')).toBe('2026-09-30');
  });

  it('counts only published posts from the current local day', () => {
    const now = new Date('2026-09-30T14:30:00Z');
    const posts: StoredPost[] = [
      post('2026-09-30T13:00:00Z'),
      post('2026-09-29T18:00:00Z'),
      { ...post('2026-09-30T13:05:00Z'), status: 'failed' },
    ];
    expect(countPublishedOnLocalDay(posts, 'America/Toronto', now)).toBe(1);
  });
});
describe('minimum post interval', () => { it('skips when the last post was 2 local days ago', () => { const result = shouldSkipForMinimumInterval([post('2026-12-20T14:00:00Z')], 'America/Toronto', new Date('2026-12-22T14:00:00Z')); expect(result.daysSinceLastPost).toBe(2); expect(result.skip).toBe(true); }); it('proceeds when the last post was 3 local days ago', () => { const result = shouldSkipForMinimumInterval([post('2026-12-20T14:00:00Z')], 'America/Toronto', new Date('2026-12-23T14:00:00Z')); expect(result.daysSinceLastPost).toBe(3); expect(result.skip).toBe(false); }); it('uses the external anchor when there are no agent posts', () => { expect(shouldSkipForMinimumInterval([], 'America/Toronto', new Date('2026-12-19T14:00:00Z')).skip).toBe(true); expect(shouldSkipForMinimumInterval([], 'America/Toronto', new Date('2026-12-20T14:00:00Z')).skip).toBe(false); }); });
