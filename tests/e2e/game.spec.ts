import { test, expect, type Page } from '@playwright/test';

type Snapshot = { status: string; floor: number; x: number; y: number; lives: number; held: number; mode: string };

async function open(page: Page, query = '') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  // Web fonts are optional; keep tests independent of the network.
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto('/' + query);
  await page.waitForFunction(() => (window as any).__nugget?.mode !== undefined);
  return errors;
}

const snap = (page: Page) =>
  page.evaluate((): Snapshot => {
    const n = (window as any).__nugget;
    const s = n.state;
    return { status: s.status, floor: s.player.floor, x: s.player.pos.x, y: s.player.pos.y, lives: s.lives, held: s.held.size, mode: n.mode };
  });

test('title screen shows the game name, difficulty choices and Play', async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator('h1.logo')).toContainText('Nugget Escape');
  await expect(page.locator('#btn-play')).toBeVisible();
  await expect(page.locator('.difficulty button')).toHaveCount(3);
  await expect(page.locator('#stage canvas')).toBeVisible();
  await expect(page.locator('#loading')).toBeHidden();
  expect(errors).toEqual([]);
});

test('Play opens the dinner cutscene, which can be skipped', async ({ page }) => {
  const errors = await open(page);
  await page.locator('#btn-play').click();
  await expect(page.locator('#cutscene')).toBeVisible();
  await expect(page.locator('#screen-title')).toBeHidden();
  await expect(page.locator('#cutscene-text')).toContainText('Dinner time');
  await expect(page.locator('#hud')).toBeHidden();
  expect(await page.evaluate(() => (window as any).__nugget.mode)).toBe('cutscene');
  await page.keyboard.press('Escape');
  await expect(page.locator('#cutscene')).toBeHidden();
  await expect(page.locator('#hud')).toBeVisible();
  const s = await snap(page);
  expect(s.mode).toBe('game');
  expect(s.status).toBe('playing');
  expect(errors).toEqual([]);
});

test('the cutscene plays to the end on its own and hands over to the game', async ({ page }) => {
  const errors = await open(page, '?cutscene&speed=12');
  await expect(page.locator('#cutscene')).toBeVisible();
  const seen = new Set<string>();
  await expect.poll(async () => {
    const t = await page.locator('#cutscene-text').textContent().catch(() => '');
    if (t) seen.add(t);
    return page.evaluate(() => (window as any).__nugget.mode);
  }, { timeout: 60_000, intervals: [100] }).toBe('game');
  expect([...seen].join(' ')).toMatch(/blink|NOT dinner|catch that nugget|escape the house/i);
  await expect(page.locator('#hud')).toBeVisible();
  const s = await snap(page);
  expect(s.status).toBe('playing');
  expect(s.x).toBeCloseTo(16.5, 1);
  expect(errors).toEqual([]);
});

test('Play starts the game with the HUD, 8 key slots and full lives', async ({ page }) => {
  const errors = await open(page);
  await page.locator('#diff-easy').click();
  await page.locator('#btn-play').click();
  await page.locator('#btn-skip').click();
  await expect(page.locator('#hud')).toBeVisible();
  await expect(page.locator('#screen-title')).toBeHidden();
  await expect(page.locator('.key-slot')).toHaveCount(8);
  await expect(page.locator('#hud-lives img')).toHaveCount(5);
  await expect(page.locator('#hud-floor')).toHaveText('Ground Floor');
  await expect(page.locator('#hud-objective')).toContainText('Find the Red key');
  expect(errors).toEqual([]);
});

test('arrow keys move the nugget and walls stop it', async ({ page }) => {
  await open(page, '?autostart&nofamily&speed=4');
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing');
  const before = await snap(page);
  await page.keyboard.down('ArrowLeft');
  await page.waitForFunction((x0) => (window as any).__nugget.state.player.pos.x < x0 - 1, before.x);
  await page.keyboard.up('ArrowLeft');
  // Keep walking into the west wall of the dining room: the nugget must stay inside.
  await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(2500);
  await page.keyboard.up('ArrowLeft');
  const after = await snap(page);
  expect(after.x).toBeGreaterThan(12.2);
});

test('pause menu stops and resumes the game', async ({ page }) => {
  await open(page, '?autostart&nofamily');
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing');
  await page.keyboard.press('KeyP');
  await expect(page.locator('#screen-pause')).toBeVisible();
  const t0 = await page.evaluate(() => (window as any).__nugget.state.time);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => (window as any).__nugget.state.time)).toBe(t0);
  await page.locator('#btn-resume').click();
  await expect(page.locator('#screen-pause')).toBeHidden();
  await page.waitForFunction((t) => (window as any).__nugget.state.time > t, t0);
});

test('a locked door shows which key is missing', async ({ page }) => {
  await open(page, '?autostart&nofamily&speed=3');
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing');
  await page.evaluate(() => { (window as any).__nugget.state.player.pos = { x: 16.5, y: 8.4 }; });
  await page.keyboard.down('ArrowDown');
  await expect(page.locator('.toast').filter({ hasText: 'You need the Red key' })).toBeVisible();
  await page.keyboard.up('ArrowDown');
});

test('family members catch the nugget and a life is lost', async ({ page }) => {
  await open(page, '?autostart&speed=2');
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing');
  await page.evaluate(() => {
    const s = (window as any).__nugget.state;
    s.unlocked.add('red');
    s.player.pos = { x: 11.5, y: 12.5 };
    const dad = s.chasers.find((c: any) => c.def.id === 'dad');
    Object.assign(dad, { pos: { x: 8.5, y: 12.5 }, facing: 0, lookBase: 0, pause: 5, path: [] });
  });
  await expect(page.locator('.toast.danger').first()).toBeVisible();
  await page.waitForFunction(() => (window as any).__nugget.state.lives === 2, undefined, { timeout: 30_000 });
  await expect(page.locator('#hud-lives img.lost')).toHaveCount(1);
});

test('out the front door, Uncle Gus drops in; skipping starts the ketchup boss fight', async ({ page }) => {
  const errors = await open(page, '?autostart&nofamily');
  await page.evaluate(() => (window as any).__nugget.toFrontDoor());
  await expect(page.locator('#cutscene')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__nugget.mode)).toBe('bossCutscene');
  await page.evaluate(() => (window as any).__nugget.seekCutscene(3));
  await expect(page.locator('#cutscene-who')).toHaveText('Uncle Gus');
  await expect(page.locator('#cutscene-text')).toContainText('fried chicken');
  await page.keyboard.press('Escape');
  await expect(page.locator('#cutscene')).toBeHidden();
  await expect(page.locator('#boss-hud')).toBeVisible();
  await expect(page.locator('.boss-name')).toHaveText('Uncle Gus');
  expect((await snap(page)).status).toBe('boss');
  // Holding the mouse button squirts ketchup at Gus.
  const box = (await page.locator('#stage').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForFunction(() => (window as any).__nugget.state.boss.hp < (window as any).__nugget.state.boss.maxHp, undefined, { timeout: 20_000 });
  await page.mouse.up();
  // An empty bottle stays empty: the meter does not fill back up on its own.
  await page.evaluate(() => { const n = (window as any).__nugget; n.state.ketchup = 0; n.state.player.invuln = 99; });
  await expect(page.locator('.ketchup-label')).toHaveText(/Empty|Grab a bottle/);
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => (window as any).__nugget.state.ketchup)).toBe(0);
  expect(await page.locator('#ketchup-fill').evaluate((el) => el.style.transform)).toBe('scaleX(0)');
  expect(errors).toEqual([]);
});

test('walking up to the kitchen fridge finds the egg easter egg', async ({ page }) => {
  const errors = await open(page, '?autostart&nofamily');
  await page.evaluate(() => {
    const s = (window as any).__nugget.state;
    s.unlocked.add('red');
    s.player.pos = { x: 10.5, y: 4.4 };
  });
  await page.keyboard.down('ArrowUp');
  await expect(page.locator('.toast.secret')).toContainText('egg', { timeout: 10_000 });
  await page.keyboard.up('ArrowUp');
  await expect(page.locator('#hud-secrets')).toBeVisible();
  await expect(page.locator('#hud-secrets')).toContainText('1/5');
  expect(errors).toEqual([]);
});

test('finding every easter egg unlocks the NUGGET RAIN button, and the family stops to eat', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // the button pulses otherwise
  const errors = await open(page, '?autostart');
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing', undefined, { timeout: 15_000 });
  await expect(page.locator('#feast-btn')).toBeHidden();
  await page.evaluate(() => {
    const s = (window as any).__nugget.state;
    for (const id of ['egg', 'book', 'duck', 'box', 'dentures']) s.secrets.add(id);
  });
  await expect(page.locator('#feast-btn')).toBeVisible();
  await page.locator('#feast-btn').click();
  await page.waitForFunction(() => (window as any).__nugget.state.feastTime > 0);
  await expect(page.locator('#floor-banner')).toHaveText('Nugget rain!');
  await expect(page.locator('#feast-btn')).toHaveClass(/cooling/);
  expect(await page.evaluate(() => (window as any).__nugget.state.chasers.every((c: any) => c.mode === 'feast'))).toBe(true);
  expect(errors).toEqual([]);
});

test('Level 2: the checkout, a shelf and the Stockroom boxes make everyone Employee of the Month', async ({ page }) => {
  const errors = await open(page, '?level=2&autostart');
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing', undefined, { timeout: 15_000 });
  const touch = async (x: number, y: number, key: string, egg: string, count: string) => {
    await page.evaluate(([x, y]) => {
      const s = (window as any).__nugget.state;
      for (const k of ['green', 'orange', 'purple']) s.unlocked.add(k);
      s.player.pos = { x, y };
      s.player.invuln = 5;
    }, [x, y]);
    await page.keyboard.down(key);
    await expect(page.locator('.toast.secret').last()).toContainText(egg, { timeout: 10_000 });
    await page.keyboard.up(key);
    if (count) await expect(page.locator('#hud-secrets')).toContainText(count);
  };
  await touch(7, 45.5, 'ArrowUp', 'grocery cart', '1/3');
  await touch(7.5, 20.5, 'ArrowLeft', 'grapes', '2/3');
  await touch(23, 7.5, 'ArrowUp', 'Employee of the Month', '');
  await expect(page.locator('#floor-banner')).toHaveText('Employee of the Month!');
  await expect(page.locator('#hud-secrets')).toContainText('3/3');
  await expect(page.locator('#feast-btn')).toBeHidden();
  expect(await page.evaluate(() => (window as any).__nugget.state.happy)).toBe(true);
  expect(errors).toEqual([]);
});

test('the robot player escapes the whole house and sees the win screen', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await open(page, '?autostart&nofamily&bot&speed=12&seed=1');
  const floors = new Set<number>();
  await expect.poll(async () => {
    const s = await snap(page);
    floors.add(s.floor);
    return s.status;
  }, { timeout: 200_000, intervals: [250] }).toBe('won');
  expect([...floors].sort()).toEqual([0, 1, 2]);
  expect(await page.evaluate(() => (window as any).__nugget.state.boss.hp)).toBe(0);
  await expect(page.locator('#screen-win')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#screen-win h2')).toHaveText('You escaped!');
  await expect(page.locator('.key-slot.used')).toHaveCount(8);
  expect(errors).toEqual([]);
});

test('Level 2 is locked on a fresh device, and beating Level 1 unlocks it and starts it on its own', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await open(page);
  await expect(page.locator('#level-2')).toBeDisabled();
  await expect(page.locator('#level-3')).toBeDisabled();
  await expect(page.locator('#level-3')).toContainText('Beat Level 2 to unlock');
  await expect(page.locator('#level-2')).toContainText('Beat Level 1 to unlock');
  // the robot beats Level 1 (quick version: no family, no boss)
  await page.goto('/?autostart&nofamily&noboss&bot&speed=12&seed=1');
  await page.waitForFunction(() => (window as any).__nugget?.mode !== undefined);
  await expect(page.locator('#screen-win')).toBeVisible({ timeout: 200_000 });
  await expect(page.locator('#win-sub')).toHaveText('Level 2 unlocked: The Grocery Store!');
  await expect(page.locator('#btn-next')).toBeVisible();
  await expect(page.locator('#win-next-note')).toContainText('Level 2 starts in');
  // ...and Level 2's street cutscene starts by itself
  await expect.poll(() => page.evaluate(() => (window as any).__nugget.mode), { timeout: 15_000 }).toBe('street');
  expect(await page.evaluate(() => (window as any).__nugget.state.level.id)).toBe(2);
  // the unlock is remembered for the menu
  await page.evaluate(() => (window as any).__nugget.toMenu());
  await expect(page.locator('#level-2')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('Level 2 opens with the street cutscene, which can be skipped into the grocery store', async ({ page }) => {
  const errors = await open(page, '?level=2');
  await expect(page.locator('#level-2')).toHaveClass(/on/);
  await page.locator('#btn-play').click();
  await expect(page.locator('#cutscene')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__nugget.mode)).toBe('street');
  await page.evaluate(() => (window as any).__nugget.seekCutscene(4));
  await expect(page.locator('#cutscene-text')).toContainText('why am I alive');
  await page.locator('#btn-skip').click();
  await expect(page.locator('#hud')).toBeVisible();
  await expect(page.locator('.key-slot')).toHaveCount(4);
  await expect(page.locator('#hud-floor')).toHaveText('FreshMart');
  await expect(page.locator('#hud-objective .obj-text')).toHaveText('Find the Green key');
  await expect(page.locator('#feast-btn')).toBeHidden();
  expect(errors).toEqual([]);
});

test('Level 2: a store employee puts the nugget back on the shelf', async ({ page }) => {
  const errors = await open(page, '?level=2&autostart&seed=1');
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing');
  await page.evaluate(() => {
    const s = (window as any).__nugget.state;
    s.chasers = s.chasers.filter((c: any) => c.def.id === 'dan');
    const dan = s.chasers[0];
    dan.pos = { x: 70.5, y: 29.5 }; dan.facing = 0; dan.lookBase = 0; dan.pause = 5;
    s.player.pos = { x: 73, y: 29.5 };
  });
  await expect(page.locator('.toast.danger').filter({ hasText: 'put you back on the shelf' })).toBeVisible({ timeout: 8000 });
  // after the caught moment, it reappears on the frozen food shelf with one life fewer
  await expect.poll(async () => { const s = await snap(page); return `${s.lives} ${s.status}`; }, { timeout: 8000 }).toBe('2 playing');
  const s = await snap(page);
  expect(Math.abs(s.x - 68.5) + Math.abs(s.y - 21.6)).toBeLessThan(1.5);
  expect(errors).toEqual([]);
});

test('typing the secret code "shalevisbest" unlocks Levels 2, 3 and 4 without beating Level 1', async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator('#level-2')).toBeDisabled();
  await expect(page.locator('#level-3')).toBeDisabled();
  await expect(page.locator('#level-4')).toBeDisabled();
  await page.keyboard.type('shalevisbest');
  await expect(page.locator('#level-2')).toBeEnabled();
  await expect(page.locator('#level-3')).toBeEnabled();
  await expect(page.locator('#level-4')).toBeEnabled();
  await expect(page.locator('#cheat-note')).toHaveText('Secret code accepted: Levels 2, 3 and 4 unlocked!');
  await page.locator('#level-2').click();
  await page.locator('#btn-play').click();
  expect(await page.evaluate(() => (window as any).__nugget.mode)).toBe('street');
  // remembered after a reload
  await page.reload();
  await page.waitForFunction(() => (window as any).__nugget?.mode !== undefined);
  await expect(page.locator('#level-2')).toBeEnabled();
  await expect(page.locator('#level-3')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('someone who beat Level 3 before Level 4 existed finds Level 4 open', async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator('#level-4')).toBeDisabled();
  // an old save: Levels 2 and 3 unlocked and a best time on the farm, but no Level 4 flag
  await page.evaluate(() => {
    localStorage.setItem('nugget-level2', '1');
    localStorage.setItem('nugget-level3', '1');
    localStorage.setItem('nugget-best-l3-normal', '321.5');
  });
  await page.reload();
  await page.waitForFunction(() => (window as any).__nugget?.mode !== undefined);
  await expect(page.locator('#level-4')).toBeEnabled();
  await expect(page.locator('#level-4 .lv-lock')).toBeHidden();
  expect(errors).toEqual([]);
});

test('Level 2: water spills make the nugget slide, and a shopper charges with a cart near a key', async ({ page }) => {
  const errors = await open(page, '?level=2&autostart&nofamily&seed=1');
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing');
  // just above the spill by the green key: walk down into it
  await page.evaluate(() => { (window as any).__nugget.state.player.pos = { x: 75.5, y: 42.3 }; });
  await page.keyboard.down('ArrowDown');
  await expect(page.locator('.toast').filter({ hasText: 'Slippery' })).toBeVisible({ timeout: 4000 });
  await page.keyboard.up('ArrowDown');
  // next to the green key from below: a shopper charges
  await page.evaluate(() => { const s = (window as any).__nugget.state; s.player.slip = 0; s.player.pos = { x: 75.5, y: 48 }; s.player.invuln = 0;
    // the slide may already have set off a shopper aimed at where the nugget was: start fresh
    s.carts = []; s.lives = 3; for (const k of s.keys) k.rush = 'armed'; });
  await expect(page.locator('.toast').filter({ hasText: 'cart is charging' }).last()).toBeVisible({ timeout: 4000 });
  expect(await page.evaluate(() => (window as any).__nugget.state.carts.length)).toBe(1);
  // standing still: run over
  await expect(page.locator('.toast').filter({ hasText: 'Run over by a shopping cart' })).toBeVisible({ timeout: 6000 });
  expect((await snap(page)).lives).toBe(2);
  expect(errors).toEqual([]);
});

test('Level 2: in the Manager\'s Office the security cameras play, the Manager walks in, and the boss fight starts', async ({ page }) => {
  const errors = await open(page, '?level=2&autostart&seed=1');
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing');
  await page.evaluate(() => (window as any).__nugget.toOffice());
  expect(await page.evaluate(() => (window as any).__nugget.mode)).toBe('bossCutscene');
  await page.evaluate(() => (window as any).__nugget.seekCutscene(7.2));
  await expect(page.locator('#cutscene-text')).toContainText('alive when they bought me');
  await page.evaluate(() => (window as any).__nugget.seekCutscene(14.5));
  await expect(page.locator('#cutscene-who')).toHaveText('The Manager');
  await expect(page.locator('#cutscene-text')).toContainText('snooping around my office');
  await page.evaluate(() => (window as any).__nugget.seekCutscene(18));
  await expect(page.locator('#cutscene-text')).toContainText('not even working here');
  await page.evaluate(() => (window as any).__nugget.seekCutscene(20.8));
  await expect(page.locator('#cutscene-text')).toHaveText('Whatever.');
  await page.locator('#btn-skip').click();
  await expect(page.locator('#boss-hud')).toBeVisible();
  await expect(page.locator('#boss-hud .boss-name')).toHaveText('The Manager');
  await expect(page.locator('#hud-objective .obj-text')).toHaveText('Squirt ketchup at the Manager!');
  expect(await page.evaluate(() => (window as any).__nugget.state.status)).toBe('boss');
  expect(errors).toEqual([]);
});

test('the robot player gets through the grocery store and beats the Manager', async ({ page }) => {
  test.setTimeout(120_000);
  // on Easy, so the run checks the whole flow rather than the robot's boss-fight luck
  const errors = await open(page, '?level=2&autostart&nofamily&bot&speed=12&seed=1&difficulty=easy');
  await expect.poll(async () => (await snap(page)).status, { timeout: 90_000, intervals: [250] }).toBe('won');
  await expect(page.locator('#screen-win')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#win-title')).toHaveText('You beat the Manager!');
  await expect(page.locator('.key-slot.used')).toHaveCount(4);
  await expect(page.locator('#win-secrets-box')).toBeVisible(); // the store has its own easter eggs now
  // beating the store unlocks the farm, which starts on its own with the bus ride
  await expect(page.locator('#win-sub')).toContainText('Level 3 unlocked: The Farm!');
  await expect(page.locator('#btn-next')).toHaveText('Play Level 3');
  await expect(page.locator('#win-next-note')).toContainText('Level 3 starts in');
  await expect.poll(() => page.evaluate(() => (window as any).__nugget.mode), { timeout: 15_000 }).toBe('farm');
  expect(await page.evaluate(() => (window as any).__nugget.state.level.id)).toBe(3);
  await page.evaluate(() => (window as any).__nugget.toMenu());
  await expect(page.locator('#level-3')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('Level 3 opens with the bus ride to the farm, where the farmer locks the nugget in the pen', async ({ page }) => {
  const errors = await open(page, '?level=3');
  await expect(page.locator('#level-3')).toHaveClass(/on/);
  await expect(page.locator('#title-eyebrow')).toHaveText('Level 3: The Farm');
  await page.locator('#btn-play').click();
  await expect(page.locator('#cutscene')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__nugget.mode)).toBe('farm');
  await page.evaluate(() => (window as any).__nugget.seekCutscene(4));
  await expect(page.locator('#cutscene-text')).toContainText('chickens live on FARMS');
  await page.evaluate(() => (window as any).__nugget.seekCutscene(18));
  await expect(page.locator('#cutscene-who')).toHaveText('The Farmer');
  await expect(page.locator('#cutscene-text')).toHaveText("Huh, you're a chicken, right? Aren't you supposed to be in your pen?");
  await page.evaluate(() => (window as any).__nugget.seekCutscene(26));
  await expect(page.locator('#cutscene-text')).toHaveText('Gotcha! Back in the pen you go.');
  // the cutscene hands over to the game by itself at the end
  await page.evaluate(() => (window as any).__nugget.seekCutscene(30.9));
  await expect.poll(() => page.evaluate(() => (window as any).__nugget.mode), { timeout: 5000 }).toBe('game');
  await expect(page.locator('#hud')).toBeVisible();
  await expect(page.locator('.key-slot')).toHaveCount(8);
  await expect(page.locator('#hud-floor')).toHaveText('Clover Hill Farm');
  await expect(page.locator('#hud-objective .obj-text')).toHaveText('Find the Red key');
  await expect(page.locator('.toast').filter({ hasText: 'Locked in the chicken pen' })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__nugget.state.maps[0].roomAt(27.5, 7.5).name)).toBe('Chicken Pen');
  expect(errors).toEqual([]);
});

test('Level 3: the farmer catches the nugget with his rake and puts it back in the pen', async ({ page }) => {
  const errors = await open(page, '?level=3&autostart&seed=1');
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing');
  await page.evaluate(() => {
    const s = (window as any).__nugget.state;
    s.unlocked.add('red');
    s.chasers = s.chasers.filter((c: any) => c.def.id === 'farmer');
    const f = s.chasers[0];
    f.pos = { x: 20.5, y: 18.5 }; f.facing = 0; f.lookBase = 0; f.pause = 5;
    s.player.pos = { x: 23, y: 18.5 };
  });
  await expect(page.locator('.toast.danger').filter({ hasText: 'The Farmer put you back in the pen' })).toBeVisible({ timeout: 8000 });
  await expect.poll(async () => { const s = await snap(page); return `${s.lives} ${s.status}`; }, { timeout: 8000 }).toBe('2 playing');
  const s = await snap(page);
  expect(Math.abs(s.x - 28.5) + Math.abs(s.y - 6.5)).toBeLessThan(1.5);
  expect(errors).toEqual([]);
});

test('Level 3: mud slows the nugget down', async ({ page }) => {
  const errors = await open(page, '?level=3&autostart&nofamily&seed=1');
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing');
  await page.evaluate(() => { const s = (window as any).__nugget.state; s.unlocked.add('red'); s.player.pos = { x: 15.5, y: 23.5 }; });
  await page.keyboard.down('ArrowRight');
  await expect(page.locator('.toast').filter({ hasText: 'Sticky mud' })).toBeVisible({ timeout: 4000 });
  expect(await page.evaluate(() => (window as any).__nugget.state.player.inMud)).toBe(true);
  await page.keyboard.up('ArrowRight');
  expect(errors).toEqual([]);
});

test('Level 3: a scarecrow, a cow, a crate and three mud dashes set every farm animal loose', async ({ page }) => {
  const errors = await open(page, '?level=3&autostart&seed=1');
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing', undefined, { timeout: 15_000 });
  const place = (x: number, y: number) => page.evaluate(([x, y]) => {
    const s = (window as any).__nugget.state;
    for (const k of ['red', 'orange', 'teal', 'green', 'purple', 'blue', 'pink']) s.unlocked.add(k);
    s.player.pos = { x, y };
    s.player.invuln = 8;
    for (const c of s.chasers) { c.mode = 'patrol'; c.path = []; c.pos = { x: 28.5, y: 6.5 }; } // keep them busy in the pen
  }, [x, y]);
  const touch = async (x: number, y: number, key: string, egg: string, count: string) => {
    await place(x, y);
    await page.keyboard.down(key);
    await expect(page.locator('.toast.secret').last()).toContainText(egg, { timeout: 10_000 });
    await page.keyboard.up(key);
    await expect(page.locator('#hud-secrets')).toContainText(count);
  };
  await touch(52.5, 27.6, 'ArrowUp', 'little crow', '1/4');
  await touch(16, 12.6, 'ArrowUp', 'chocolate milk', '2/4');
  await touch(53.5, 6.6, 'ArrowDown', 'baby chick', '3/4');
  // three dashes in the mud
  for (let i = 1; i <= 3; i++) {
    await place(18.5, 23.5);
    await page.keyboard.down('ArrowRight');
    await page.keyboard.press('Space');
    await page.waitForFunction((n) => (window as any).__nugget.state.mudDashes >= n, i);
    await page.keyboard.up('ArrowRight');
    if (i < 3) await page.waitForFunction(() => (window as any).__nugget.state.player.dashCd <= 0);
  }
  await expect(page.locator('#floor-banner')).toHaveText('Animal stampede!');
  await expect(page.locator('.toast.secret').last()).toContainText('All the farm animals just broke out');
  await expect(page.locator('#hud-secrets')).toContainText('4/4');
  await expect(page.locator('#feast-btn')).toBeHidden();
  expect(await page.evaluate(() => (window as any).__nugget.state.happy)).toBe(true);
  await page.waitForTimeout(800); // let the animals run around for a bit
  expect(errors).toEqual([]);
});

test('Level 3: out on the country road the Farmer comes after the nugget on his tractor, then with his rake', async ({ page }) => {
  const errors = await open(page, '?level=3&autostart&nofamily&seed=1');
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing');
  await page.evaluate(() => (window as any).__nugget.toRoad());
  // no cutscene: he roars up the road on the tractor
  await expect(page.locator('#boss-hud')).toBeVisible();
  await expect(page.locator('#boss-hud .boss-name')).toHaveText('The Farmer');
  await expect(page.locator('#hud-objective .obj-text')).toHaveText('Squirt ketchup at the tractor!');
  await expect(page.locator('.toast').filter({ hasText: 'Not so fast, chicken!' })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__nugget.state.boss.mode)).toBe('arrive');
  // wreck the tractor: BOOM, and the Farmer grabs his rake
  await page.evaluate(() => { const b = (window as any).__nugget.state.boss; b.mode = 'explode'; b.timer = 0.3; });
  await expect(page.locator('.toast').filter({ hasText: 'grabs his rake' })).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#hud-objective .obj-text')).toHaveText('Squirt ketchup at the Farmer!');
  // hooked on the rake and reeled in: CHOMP, the end of the level
  await page.evaluate(() => {
    const s = (window as any).__nugget.state;
    s.player.pos = { x: s.boss.pos.x + 2, y: s.boss.pos.y };
    s.boss.mode = 'pull'; s.boss.wiggles = 0; s.boss.timer = 99;
  });
  await expect(page.locator('#screen-over')).toBeVisible({ timeout: 8000 });
  await expect(page.locator('#over-text')).toContainText('CHOMP');
  expect(await page.evaluate(() => (window as any).__nugget.state.lives)).toBe(3);
  // trying again starts back at the Farmer on the road, not locked in the pen
  await expect(page.locator('#btn-retry')).toHaveText('Fight the Farmer again');
  await expect(page.locator('#btn-retry-level')).toBeVisible();
  await page.locator('#btn-retry').click();
  await expect(page.locator('#screen-over')).toBeHidden();
  await expect(page.locator('#boss-hud')).toBeVisible();
  const back = await page.evaluate(() => { const s = (window as any).__nugget.state; return { status: s.status, phase: s.boss.phase, keys: s.held.size, bitten: s.bitten }; });
  expect(back).toEqual({ status: 'boss', phase: 1, keys: 8, bitten: false });
  expect(errors).toEqual([]);
});

test('out of lives against Uncle Gus: try again from the boss, or start the level over', async ({ page }) => {
  const errors = await open(page, '?autostart&nofamily&seed=1');
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing');
  await page.evaluate(() => (window as any).__nugget.toFrontDoor());
  await page.evaluate(() => (window as any).__nugget.skipCutscene());
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'boss');
  // one hit left, then a belly slam lands on the nugget
  await page.evaluate(() => {
    const s = (window as any).__nugget.state;
    s.lives = 1; s.player.invuln = 0;
    s.boss.mode = 'jump'; s.boss.jump = 0.99; s.boss.timer = 0.01; s.boss.jumpFrom = { ...s.player.pos }; s.boss.target = { ...s.player.pos };
    s.boss.pos = { ...s.player.pos };
  });
  await expect(page.locator('#screen-over')).toBeVisible({ timeout: 8000 });
  await expect(page.locator('#btn-retry')).toHaveText('Fight Uncle Gus again');
  await page.locator('#btn-retry').click();
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'boss');
  const s1 = await page.evaluate(() => { const s = (window as any).__nugget.state; return { lives: s.lives, full: s.settings.lives, hp: s.boss.hp, max: s.boss.maxHp, gold: s.unlocked.has('gold') }; });
  expect(s1.lives).toBe(s1.full);
  expect(s1.hp).toBe(s1.max);
  expect(s1.gold).toBe(true);
  // lose again and pick "Start the level over": back to the start with no keys
  await page.evaluate(() => {
    const s = (window as any).__nugget.state;
    s.lives = 1; s.player.invuln = 0;
    s.boss.mode = 'jump'; s.boss.jump = 0.99; s.boss.timer = 0.01; s.boss.jumpFrom = { ...s.player.pos }; s.boss.target = { ...s.player.pos };
    s.boss.pos = { ...s.player.pos };
  });
  await expect(page.locator('#screen-over')).toBeVisible({ timeout: 8000 });
  await page.locator('#btn-retry-level').click();
  await page.waitForFunction(() => (window as any).__nugget.state.status !== 'gameover');
  const s2 = await page.evaluate(() => { const s = (window as any).__nugget.state; return { boss: s.boss, keys: s.held.size }; });
  expect(s2).toEqual({ boss: null, keys: 0 });
  expect(errors).toEqual([]);
});

test('the robot player escapes the farm through the gold gate and beats the Farmer', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = await open(page, '?level=3&autostart&nofamily&bot&speed=12&seed=1');
  await expect.poll(async () => (await snap(page)).status, { timeout: 120_000, intervals: [250] }).toBe('won');
  await expect(page.locator('#screen-win')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#win-title')).toHaveText('You beat the Farmer!');
  await expect(page.locator('.key-slot.used')).toHaveCount(8);
  // beating the farm unlocks the laboratory, which starts on its own with the walk into town
  await expect(page.locator('#win-sub')).toContainText('Level 4 unlocked: The Laboratory!');
  await expect(page.locator('#btn-next')).toHaveText('Play Level 4');
  await expect(page.locator('#win-next-note')).toContainText('Level 4 starts in');
  await expect.poll(() => page.evaluate(() => (window as any).__nugget.mode), { timeout: 15_000 }).toBe('lab');
  expect(await page.evaluate(() => (window as any).__nugget.state.level.id)).toBe(4);
  await page.evaluate(() => (window as any).__nugget.toMenu());
  await expect(page.locator('#level-4')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('Level 4 opens with the Farmer remembering the nugget and a newspaper on a tree, then starts in the lab', async ({ page }) => {
  const errors = await open(page, '?level=4');
  await expect(page.locator('#level-4')).toHaveClass(/on/);
  await expect(page.locator('#title-eyebrow')).toHaveText('Level 4: The Laboratory');
  await page.locator('#btn-play').click();
  await expect(page.locator('#cutscene')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__nugget.mode)).toBe('lab');
  await page.evaluate(() => (window as any).__nugget.seekCutscene(3));
  await expect(page.locator('#cutscene-who')).toHaveText('The Farmer');
  await expect(page.locator('#cutscene-text')).toHaveText('Hey, I remember you! You are the chicken that was taken to the laboratory for some secret testing.');
  await page.evaluate(() => (window as any).__nugget.seekCutscene(7));
  await expect(page.locator('#cutscene-text')).toHaveText('How are you still alive?! Did their experiment work?!');
  await page.evaluate(() => (window as any).__nugget.seekCutscene(12.5));
  await expect(page.locator('#cutscene-text')).toContainText('thinking really hard about what the farmer said');
  await page.evaluate(() => (window as any).__nugget.seekCutscene(21));
  await expect(page.locator('#cutscene-text')).toContainText('A newspaper, stapled to a tree!');
  await page.evaluate(() => (window as any).__nugget.seekCutscene(23));
  await expect(page.locator('#cutscene-who')).toHaveText('THE DAILY CLUCK');
  await expect(page.locator('#cutscene-text')).toContainText('7 Beaker Lane');
  await page.evaluate(() => (window as any).__nugget.seekCutscene(29));
  await expect(page.locator('#cutscene-text')).toContainText("I'm going!");
  // the cutscene hands over to the game by itself at the end
  await page.evaluate(() => (window as any).__nugget.seekCutscene(36.9));
  await expect.poll(() => page.evaluate(() => (window as any).__nugget.mode), { timeout: 5000 }).toBe('game');
  await expect(page.locator('#hud')).toBeVisible();
  await expect(page.locator('.key-slot')).toHaveCount(6);
  await expect(page.locator('#hud-floor')).toHaveText('Featherstone Labs');
  await expect(page.locator('#hud-objective .obj-text')).toHaveText('Find the Red key');
  await expect(page.locator('.toast').filter({ hasText: 'Sneak into Featherstone Labs' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('Level 4: walking into a laser while it is on sets off the alarm', async ({ page }) => {
  const errors = await open(page, '?level=4&autostart&seed=1');
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing');
  await page.evaluate(() => {
    const s = (window as any).__nugget.state;
    // just as the laser curtain across the lobby switches on
    const l = s.maps[1].def.lasers.find((l: any) => l.x === 30 && l.h === 17);
    const k = (((s.time + l.phase) % l.period) + l.period) % l.period;
    s.time += l.period - k + 0.05;
    s.player.pos = { x: 29.5, y: 24.5 };
  });
  await page.keyboard.down('ArrowRight');
  await expect(page.locator('.toast.danger').filter({ hasText: 'You tripped a laser' })).toBeVisible({ timeout: 4000 });
  await page.keyboard.up('ArrowRight');
  expect(await page.evaluate(() => (window as any).__nugget.state.alarms)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('Level 4: down in the basement, the gold door opens the Secret Archive and wins the level', async ({ page }) => {
  const errors = await open(page, '?level=4&autostart&nofamily&seed=1');
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing');
  await page.evaluate(() => (window as any).__nugget.toArchive());
  await expect(page.locator('#hud-floor')).toHaveText('Top Secret Basement');
  await expect(page.locator('#hud-objective .obj-text')).toHaveText('Open the Secret Archive!');
  await page.keyboard.down('ArrowUp');
  await expect(page.locator('#screen-win')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.up('ArrowUp');
  await expect(page.locator('#win-title')).toHaveText('You found the secret files!');
  await expect(page.locator('#win-sub')).toContainText('PROJECT SPARK');
  await expect(page.locator('#btn-next')).toBeHidden();
  await expect(page.locator('#win-next-note')).toBeHidden();
  expect(errors).toEqual([]);
});

test('the robot player sneaks through the whole laboratory to the Secret Archive', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = await open(page, '?level=4&autostart&nofamily&bot&speed=12&seed=1');
  await expect.poll(async () => (await snap(page)).status, { timeout: 120_000, intervals: [250] }).toBe('won');
  await expect(page.locator('#screen-win')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#win-title')).toHaveText('You found the secret files!');
  await expect(page.locator('.key-slot.used')).toHaveCount(6);
  expect(errors).toEqual([]);
});

test('phone: touch controls appear and nothing overflows @phone', async ({ page }) => {
  await open(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
  await page.locator('#btn-play').tap();
  await expect(page.locator('#btn-skip')).toBeVisible();
  await page.locator('#btn-skip').tap();
  await expect(page.locator('#touch')).toBeVisible();
  await expect(page.locator('#dash-btn')).toBeVisible();
  const before = await snap(page);
  await page.waitForFunction(() => (window as any).__nugget.state.status === 'playing');
  const stick = await page.locator('#stick').boundingBox();
  await page.evaluate(({ x, y }) => {
    const el = document.getElementById('stick')!;
    el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 7, clientX: x, clientY: y, bubbles: true }));
    el.dispatchEvent(new PointerEvent('pointermove', { pointerId: 7, clientX: x - 60, clientY: y, bubbles: true }));
  }, { x: stick!.x + stick!.width / 2, y: stick!.y + stick!.height / 2 });
  await page.waitForFunction((x0) => (window as any).__nugget.state.player.pos.x < x0 - 0.5, before.x);
});

test('phone: the boss fight has a big SQUIRT button that fires ketchup @phone', async ({ page }) => {
  const errors = await open(page, '?autostart&nofamily');
  await page.evaluate(() => (window as any).__nugget.toFrontDoor());
  await page.locator('#btn-skip').tap();
  await expect(page.locator('#fire-btn')).toBeVisible();
  await expect(page.locator('#dash-btn')).toBeVisible();
  await expect(page.locator('#stick')).toBeVisible();
  const fire = (await page.locator('#fire-btn').boundingBox())!;
  const dash = (await page.locator('#dash-btn').boundingBox())!;
  const vw = page.viewportSize()!;
  // Buttons stay on screen and do not overlap.
  expect(fire.x + fire.width).toBeLessThanOrEqual(vw.width);
  expect(fire.y + fire.height).toBeLessThanOrEqual(vw.height);
  expect(dash.y + dash.height <= fire.y || dash.x + dash.width <= fire.x).toBe(true);
  await page.evaluate(({ x, y }) => {
    const el = document.getElementById('fire-btn')!;
    el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
  }, { x: fire.x + fire.width / 2, y: fire.y + fire.height / 2 });
  await page.waitForFunction(() => (window as any).__nugget.state.ketchup < 8, undefined, { timeout: 10_000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
  expect(errors).toEqual([]);
});

test('phone: playable sideways (landscape) too @phone', async ({ page }) => {
  await page.setViewportSize({ width: 915, height: 412 });
  await open(page, '?autostart&nofamily');
  await expect(page.locator('#hud')).toBeVisible();
  await page.evaluate(() => (window as any).__nugget.toFrontDoor());
  await page.locator('#btn-skip').tap();
  for (const id of ['#fire-btn', '#dash-btn', '#stick', '#boss-hud']) {
    const b = (await page.locator(id).boundingBox())!;
    expect(b.y + b.height, id).toBeLessThanOrEqual(412);
    expect(b.y, id).toBeGreaterThanOrEqual(0);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});
