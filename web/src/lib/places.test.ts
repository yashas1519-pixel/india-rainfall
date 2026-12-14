import { describe, expect, it } from 'vitest';
import { indexEntry, matchName, matchScore, norm, pickKey, rankMatches, type PlaceEntry } from './places';

describe('norm', () => {
  it.each([
    ['Pune', 'pune'],
    ['Navi Mumbai', 'navimumbai'],
    ['Bhāgalpur', 'bhagalpur'],
    ['Sāo-José', 'saojose'],
    ["Port Blair (Sri Vijaya Puram)", 'portblairsrivijayapuram'],
    ['  ', ''],
    ['१२३ Delhi', 'delhi'],
  ])('%s -> %s', (a, b) => expect(norm(a)).toBe(b));
});

describe('pickKey (prefix-free 3/4-char shard keys)', () => {
  const keys = ['pun', 'mum', 'rama', 'ramb', 'ra_', 'bom'];
  it('picks the 3-char key', () => {
    expect(pickKey('Pune', keys)).toEqual({ key: 'pun' });
    expect(pickKey('pun', keys)).toEqual({ key: 'pun' });
    expect(pickKey('Bombay', keys)).toEqual({ key: 'bom' });
  });
  it('picks a split 4-char key', () => {
    expect(pickKey('Ramanagara', keys)).toEqual({ key: 'rama' });
    expect(pickKey('rambagh', keys)).toEqual({ key: 'ramb' });
  });
  it('asks for more characters when the needed key is longer', () => {
    expect(pickKey('ram', keys)).toEqual({ needMore: true });
    expect(pickKey('pu', keys)).toEqual({ needMore: true });
  });
  it('normalises before choosing', () => {
    expect(pickKey('Rāmā nagar', keys)).toEqual({ key: 'rama' });
  });
  it('returns null when no shard can match', () => {
    expect(pickKey('xyzzy', keys)).toBeNull();
  });
});

describe('ranking', () => {
  const E = (name: string, pop: number, kind: 0 | 1 | 2 = 0, alts?: string[]): PlaceEntry => [name, 0, 0, 0, 0, 0, pop, kind, alts];
  const list = [
    E('Mumbai', 12_000_000, 0, ['Bombay']),
    E('Pune', 3_100_000, 0, ['Poona']),
    E('Navi Mumbai', 1_100_000),
    E('Punalur', 47_000),
    E('Bombay Hook', 0, 1),
  ].map(indexEntry);

  it('scores exact, prefix, word and alt matches', () => {
    expect(matchScore(list[1], 'pune')).toBe(0);
    expect(matchScore(list[3], 'pun')).toBe(2);
    expect(matchScore(list[2], 'mum')).toBe(3);
    expect(matchScore(list[0], 'bombay')).toBe(1);
    expect(matchScore(list[1], 'poo')).toBe(4);
    expect(matchScore(list[1], 'xyz')).toBe(-1);
  });
  it('ranks by match quality, then input (population) order', () => {
    expect(rankMatches(list, 'Pun', 5).map((h) => h.x.e[0])).toEqual(['Pune', 'Punalur']);
    expect(rankMatches(list, 'Mumbai', 5).map((h) => h.x.e[0])).toEqual(['Mumbai', 'Navi Mumbai']);
    expect(rankMatches(list, 'Bombay', 5).map((h) => h.x.e[0])).toEqual(['Mumbai', 'Bombay Hook']);
    expect(rankMatches(list, 'Poona', 5).map((h) => h.x.e[0])).toEqual(['Pune']);
  });
  it('matches region names', () => {
    expect(matchName('Pune', 'pune')).toBe(0);
    expect(matchName('Bengaluru Urban', 'urb')).toBe(3);
    expect(matchName('Maharashtra', 'pune')).toBe(-1);
  });
});
