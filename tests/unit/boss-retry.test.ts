import { describe, expect, it } from 'vitest';
import { createGame, update, retryBoss, lostToBoss, type Input } from '../../src/game/state';
import { beginBossFight, bossDef, makeBoss } from '../../src/game/boss';
import type { LevelId } from '../../src/game/levels';

const idle: Input = { mx: 0, my: 0, dash: false };

/** Into the boss fight of a level with every key found, then lose it. */
function loseBossFight(level: LevelId, { bitten = false } = {}) {
  const s = createGame('normal', { level, noFamily: true, seed: 1, skipIntro: true });
  s.time = 123;
  s.timesSpotted = 4;
  s.timesCaught = 2;
  for (const c of s.level.keyOrder) { s.held.add(c); s.unlocked.add(c); }
  s.status = 'bossIntro';
  s.boss = makeBoss(s);
  beginBossFight(s);
  s.boss.hp = 3;
  s.lives = 0;
  s.status = 'gameover';
  s.bitten = bitten;
  return s;
}

describe('trying a boss fight again', () => {
  for (const level of [1, 2, 3] as LevelId[]) {
    it(`level ${level}: starts again at the boss with every key and full lives`, () => {
      const old = loseBossFight(level);
      expect(lostToBoss(old)).toBe(true);
      const s = retryBoss(old, { noFamily: true });
      expect(s.level.id).toBe(level);
      expect(s.status).toBe('bossIntro');
      expect(s.lives).toBe(s.settings.lives);
      expect(s.boss!.hp).toBe(s.boss!.maxHp);
      expect(s.player.pos).toEqual(bossDef(s).entry);
      expect(s.player.floor).toBe(old.player.floor);
      for (const c of s.level.keyOrder) { expect(s.held.has(c)).toBe(true); expect(s.unlocked.has(c)).toBe(true); }
      expect(s.keys.every((k) => k.taken)).toBe(true);
      // the clock and stats carry on
      expect(s.time).toBe(123);
      expect(s.timesSpotted).toBe(4);
      expect(s.timesCaught).toBe(2);
      // and the fight starts when the intro is over
      beginBossFight(s);
      expect(s.status).toBe('boss');
      update(s, idle, 1 / 60);
      expect(s.status).toBe('boss');
    });
  }

  it('level 3: bitten by the Farmer, the retry is back on the road, not in the pen', () => {
    const s = retryBoss(loseBossFight(3, { bitten: true }));
    expect(s.bitten).toBe(false);
    expect(s.boss!.phase).toBe(1);
    expect(s.player.pos).toEqual(bossDef(s).entry);
  });

  it('a game lost before the boss is not a boss loss', () => {
    const s = createGame('normal', { level: 1, seed: 1 });
    s.status = 'gameover';
    expect(lostToBoss(s)).toBe(false);
  });
});
