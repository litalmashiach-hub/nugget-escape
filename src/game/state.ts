import { secretsFor, touchingSecret, closestPoint, FEAST_TIME, FEAST_RECHARGE, type SecretId } from './secrets';
import { LEVELS, type LevelDef, type LevelId } from './levels';
import { updateCarts, type Cart } from './carts';
import { buildMaps, type FloorMap } from './map';
import { findPath } from './path';
import { canSee, angleDiff } from './vision';
import { makeBoss, updateBossFight, bossDef, type Boss, type Shot, type Bottle } from './boss';
import {
  DIFFICULTY, KEY_INFO,
  type Difficulty, type DifficultySettings, type FamilyDef, type FloorDef, type KeyColor, type Vec,
} from './types';

export const PLAYER_RADIUS = 0.28;
export const FAMILY_RADIUS = 0.34;
export const PLAYER_SPEED = 4.3;
export const DASH_MULT = 2.1;
export const DASH_TIME = 0.22;
export const DASH_COOLDOWN = 1.6;
export const INTRO_TIME = 1.3;
export const CAUGHT_TIME = 1.7;
export const INVULN_TIME = 2.2;
/** Water spills: how long a slide lasts, how fast it is (times walking speed), and how far the splash is heard. */
export const SLIP_TIME = 0.75;
export const SLIP_SPEED = 1.5;
export const SPLASH_RANGE = 6.5;
/** Mud puddles: walking speed while wading through (times normal). */
export const MUD_SPEED = 0.5;
/** Laser tripwires: how far away the alarm brings people running, and how long until it can go off again. */
export const ALARM_RANGE = 15;
export const ALARM_COOLDOWN = 3;

export interface Input {
  mx: number;
  my: number;
  /** True only on the frame dash was pressed. */
  dash: boolean;
  /** Held down to squirt ketchup (boss fight only). */
  fire?: boolean;
}

export type GameEvent =
  | { type: 'key'; color: KeyColor; x: number; y: number }
  | { type: 'secret'; id: SecretId; x: number; y: number }
  | { type: 'feast' }
  /** Level 2: all three easter eggs found, so every employee is Employee of the Month. */
  | { type: 'employeeOfMonth' }
  /** Level 3: all four easter eggs found, so every farm animal escapes and nobody chases the nugget. */
  | { type: 'stampede' }
  /** Level 3: dashed in the mud (count so far, toward the piggy easter egg). */
  | { type: 'mudDash'; count: number; x: number; y: number }
  | { type: 'feastEnd' }
  | { type: 'chomp'; id: string; floor: number; x: number; y: number }
  | { type: 'unlock'; color: KeyColor; x: number; y: number }
  | { type: 'locked'; color: KeyColor }
  | { type: 'alert'; id: string }
  | { type: 'lost'; id: string }
  | { type: 'caught'; by: string }
  | { type: 'floor'; floor: number }
  | { type: 'dash' }
  | { type: 'respawn' }
  | { type: 'win' }
  | { type: 'gameover' }
  | { type: 'bossIntro' }
  | { type: 'bossStart' }
  | { type: 'squirt' }
  | { type: 'bossHit'; x: number; y: number; hp: number }
  | { type: 'bossDown' }
  | { type: 'throw' }
  | { type: 'slam'; x: number; y: number }
  | { type: 'stamp'; x: number; y: number }
  | { type: 'dodgeWave' }
  | { type: 'hurt' }
  | { type: 'refill' }
  | { type: 'bottle'; x: number; y: number }
  | { type: 'slip'; x: number; y: number }
  | { type: 'mud'; x: number; y: number }
  /** Level 4: the nugget walked into a laser beam that was switched on. */
  | { type: 'alarm'; x: number; y: number; floor: number }
  | { type: 'rush'; x: number; y: number }
  | { type: 'cartCrash'; x: number; y: number }
  | { type: 'bumped' }
  // the Farmer boss (Level 3)
  | { type: 'rev' }
  | { type: 'charge' }
  | { type: 'crash'; x: number; y: number }
  | { type: 'tractorSmoke'; x: number; y: number }
  | { type: 'tractorBoom'; x: number; y: number }
  | { type: 'rakeSwipe' }
  | { type: 'dodgeRake' }
  | { type: 'hooked' }
  | { type: 'wiggle'; left: number }
  | { type: 'wriggleFree' }
  | { type: 'bite' };

export type ChaserMode = 'patrol' | 'alert' | 'chase' | 'search' | 'return' | 'feast';

export interface Chaser {
  def: FamilyDef;
  floor: number;
  pos: Vec;
  facing: number;
  mode: ChaserMode;
  timer: number;
  pause: number;
  lookBase: number;
  wp: number;
  path: Vec[];
  pathTimer: number;
  lastSeen: Vec | null;
  sinceSeen: number;
  seesPlayer: boolean;
  moving: boolean;
  walkPhase: number;
  /** Speed factor for the current patrol walk: people amble faster or slower each time. */
  stride: number;
}

/** A chicken nugget that rained from the ceiling. `drop` counts down to when it lands. */
export interface Food {
  floor: number;
  x: number;
  y: number;
  drop: number;
  eaten: boolean;
}

export interface Player {
  floor: number;
  pos: Vec;
  facing: number;
  moving: boolean;
  hidden: boolean;
  dashTime: number;
  dashCd: number;
  invuln: number;
  walkPhase: number;
  fireCd: number;
  /** Stairs ignore the nugget right after arriving until the player lets go or turns. */
  stairsArmed: boolean;
  arriveDir: Vec;
  /** Sliding across a water spill: seconds left and the direction of the slide. */
  slip: number;
  slipDir: Vec;
  /** Wading through mud right now. */
  inMud: boolean;
}

export interface KeyItem {
  color: KeyColor;
  floor: number;
  x: number;
  y: number;
  taken: boolean;
  /** Level 2: a shopper's cart charges the first time the nugget comes close. */
  rush: 'armed' | 'used';
}

export type Status = 'intro' | 'playing' | 'caught' | 'bossIntro' | 'boss' | 'won' | 'gameover';

export interface GameOptions {
  noFamily?: boolean;
  /** Escaping through the front door wins at once (no boss fight). */
  noBoss?: boolean;
  /** Start playing at once (the opening cutscene already showed the nugget hopping off the plate). */
  skipIntro?: boolean;
  floors?: FloorDef[];
  /** Which level to play (default 1, the house). */
  level?: LevelId;
  /** Fixes the family's random wandering (for tests and replays). */
  seed?: number;
}

/** Small seeded random number generator (mulberry32). */
export function makeRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GameState {
  level: LevelDef;
  maps: FloorMap[];
  /** Random numbers for the family's wandering. */
  rand: () => number;
  difficulty: Difficulty;
  settings: DifficultySettings;
  player: Player;
  chasers: Chaser[];
  keys: KeyItem[];
  held: Set<KeyColor>;
  unlocked: Set<KeyColor>;
  lives: number;
  status: Status;
  statusTimer: number;
  time: number;
  timesSpotted: number;
  /** Easter eggs found so far. */
  secrets: Set<SecretId>;
  /** Level 2: every employee is Employee of the Month and too happy to chase anyone. */
  happy: boolean;
  /** Level 3: times the nugget has dashed while in the mud (three finds the piggy). */
  mudDashes: number;
  /** Nugget rain: seconds left, seconds until it can be used again, and the nuggets on the floors. */
  feastTime: number;
  feastCd: number;
  food: Food[];
  timesCaught: number;
  checkpoint: { floor: number; x: number; y: number };
  events: GameEvent[];
  lockedCd: number;
  /** Seconds until the next "mud!" event can fire (so the toast doesn't repeat every step). */
  mudCd: number;
  /** Seconds until a laser tripwire can set off the alarm again. */
  alarmCd: number;
  /** How many times the nugget set off the alarm. */
  alarms: number;
  caughtBy: string | null;
  /** The Farmer reeled the nugget in on his rake and bit it: the end of the level. */
  bitten: boolean;
  noBoss: boolean;
  /** Uncle Gus, once the nugget is out of the front door. */
  boss: Boss | null;
  /** Flying ketchup and drumsticks during the boss fight. */
  shots: Shot[];
  /** Squirts left in the ketchup bottle, and seconds since the last bottle appeared while empty. */
  ketchup: number;
  refill: number;
  /** Full ketchup bottles lying in the garden while the nugget's bottle is empty. */
  bottles: Bottle[];
  /** Level 2: shoppers charging with their carts. */
  carts: Cart[];
}

const makeChaser = (def: FamilyDef, floor: number): Chaser => ({
  def,
  floor,
  pos: { x: def.start[0] + 0.5, y: def.start[1] + 0.5 },
  facing: Math.PI / 2,
  mode: 'patrol',
  timer: 0,
  pause: 0.6,
  lookBase: Math.PI / 2,
  wp: 0,
  path: [],
  pathTimer: 0,
  lastSeen: null,
  sinceSeen: 0,
  seesPlayer: false,
  moving: false,
  walkPhase: 0,
  stride: 1,
});

export function createGame(difficulty: Difficulty = 'normal', opts: GameOptions = {}): GameState {
  const level = LEVELS[opts.level ?? 1];
  const floors = opts.floors ?? level.floors;
  const START = level.start;
  const maps = buildMaps(floors);
  const settings = DIFFICULTY[difficulty];
  return {
    level,
    maps,
    difficulty,
    settings,
    player: {
      floor: START.floor,
      pos: { x: START.x, y: START.y },
      facing: Math.PI / 2,
      moving: false,
      hidden: false,
      dashTime: 0,
      dashCd: 0,
      invuln: 0,
      walkPhase: 0,
      fireCd: 0,
      stairsArmed: true,
      slip: 0,
      slipDir: { x: 0, y: 0 },
      inMud: false,
      arriveDir: { x: 0, y: 0 },
    },
    rand: makeRandom(opts.seed ?? Math.floor(Math.random() * 2 ** 31)),
    chasers: opts.noFamily ? [] : floors.flatMap((fl) => fl.family.map((d) => makeChaser(d, fl.id))),
    keys: floors.flatMap((fl) => fl.keys.map((k) => ({ ...k, x: k.x + 0.5, y: k.y + 0.5, floor: fl.id, taken: false, rush: 'armed' as const }))),
    held: new Set(),
    unlocked: new Set(),
    lives: settings.lives,
    status: opts.skipIntro ? 'playing' : 'intro',
    statusTimer: opts.skipIntro ? 0 : INTRO_TIME,
    time: 0,
    timesSpotted: 0,
    secrets: new Set(),
    happy: false,
    mudDashes: 0,
    feastTime: 0,
    feastCd: 0,
    food: [],
    timesCaught: 0,
    checkpoint: { floor: START.floor, x: START.x, y: START.y },
    events: [],
    lockedCd: 0,
    mudCd: 0,
    alarmCd: 0,
    alarms: 0,
    caughtBy: null,
    bitten: false,
    noBoss: !!opts.noBoss || level.boss === false,
    boss: null,
    shots: [],
    ketchup: 0,
    refill: 0,
    bottles: [],
    carts: [],
  };
}

/**
 * Lost a boss fight (out of lives, or bitten by the Farmer)? Try again from the start of the
 * boss fight instead of the start of the level: every key is still found, lives are full again,
 * and the clock and stats carry on (so a best time still counts the whole level).
 */
export function retryBoss(old: GameState, opts: GameOptions = {}): GameState {
  const s = createGame(old.difficulty, { ...opts, level: old.level.id, skipIntro: true });
  for (const k of s.keys) { k.taken = true; s.held.add(k.color); s.unlocked.add(k.color); }
  s.time = old.time;
  s.timesSpotted = old.timesSpotted;
  s.timesCaught = old.timesCaught;
  s.alarms = old.alarms;
  s.secrets = new Set(old.secrets);
  s.happy = old.happy;
  s.mudDashes = old.mudDashes;
  s.feastCd = old.feastCd;
  s.carts = [];
  s.player.floor = old.player.floor;
  s.player.pos = { ...bossDef(s).entry };
  s.player.facing = Math.PI / 2;
  s.checkpoint = { floor: s.player.floor, x: s.player.pos.x, y: s.player.pos.y };
  s.status = 'bossIntro';
  s.boss = makeBoss(s);
  s.shots = [];
  return s;
}

/** True when the game just ended in a boss fight (so "Try again" can start at the boss). */
export function lostToBoss(state: GameState) {
  return state.status === 'gameover' && !!state.boss;
}

// ---------------------------------------------------------------- movement

/** Does a circle at (x, y) overlap any tile that is not walkable? */
export function circleBlocked(walk: (x: number, y: number) => boolean, x: number, y: number, r: number): boolean {
  const x0 = Math.floor(x - r), x1 = Math.floor(x + r);
  const y0 = Math.floor(y - r), y1 = Math.floor(y + r);
  for (let ty = y0; ty <= y1; ty++)
    for (let tx = x0; tx <= x1; tx++) {
      if (walk(tx, ty)) continue;
      const cx = Math.max(tx, Math.min(x, tx + 1));
      const cy = Math.max(ty, Math.min(y, ty + 1));
      if ((cx - x) ** 2 + (cy - y) ** 2 < r * r - 1e-9) return true;
    }
  return false;
}

/** Moves with wall sliding, plus a gentle nudge around corners so doorways are easy to enter. */
export function moveCircle(walk: (x: number, y: number) => boolean, pos: Vec, dx: number, dy: number, r: number): boolean {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.05));
  const sx = dx / steps, sy = dy / steps;
  let moved = false;
  for (let i = 0; i < steps; i++) {
    if (sx) {
      if (!circleBlocked(walk, pos.x + sx, pos.y, r)) { pos.x += sx; moved = true; }
      else if (!sy) moved = nudge(walk, pos, 'y', sx, r) || moved;
    }
    if (sy) {
      if (!circleBlocked(walk, pos.x, pos.y + sy, r)) { pos.y += sy; moved = true; }
      else if (!sx) moved = nudge(walk, pos, 'x', sy, r) || moved;
    }
  }
  return moved;
}

function nudge(walk: (x: number, y: number) => boolean, pos: Vec, axis: 'x' | 'y', push: number, r: number) {
  // Pushing into a wall: if an opening is close by, slide sideways toward it.
  const along = axis === 'x' ? pos.x : pos.y;
  const base = Math.floor(along);
  let target: number | null = null;
  for (const c of [base + 0.5, base - 0.5, base + 1.5]) {
    if (Math.abs(c - along) > 0.75) continue;
    const free = axis === 'y' ? !circleBlocked(walk, pos.x + push, c, r) : !circleBlocked(walk, c, pos.y + push, r);
    if (free && (target === null || Math.abs(c - along) < Math.abs(target - along))) target = c;
  }
  if (target === null) return false;
  const off = target - along;
  if (Math.abs(off) < 1e-3) return false;
  const step = Math.sign(off) * Math.min(Math.abs(off), Math.abs(push));
  const nx = axis === 'x' ? pos.x + step : pos.x, ny = axis === 'y' ? pos.y + step : pos.y;
  if (circleBlocked(walk, nx, ny, r)) return false;
  pos.x = nx;
  pos.y = ny;
  return true;
}

const lerpAngle = (a: number, b: number, t: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, t);
};

// ---------------------------------------------------------------- objective / hints

export function roomNameOf(state: GameState, floor: number, x: number, y: number) {
  return state.maps[floor].roomAt(x, y)?.name ?? 'the house';
}

/** Room that sits behind a door of this color. */
export function doorRoom(state: GameState, color: KeyColor) {
  for (const m of state.maps) {
    const r = m.def.rooms.find((r) => r.door === color);
    if (r) return { floor: m.def.id, room: r };
  }
  return null;
}

export function findDoor(state: GameState, color: KeyColor) {
  for (const m of state.maps) {
    const d = m.doors.find((d) => d.color === color);
    if (d) return { floor: m.def.id, door: d };
  }
  return null;
}

/** A tile just in front of a door (for naming the room it is in). */
function doorSpot(state: GameState, color: KeyColor): [number, number] {
  const d = findDoor(state, color);
  return d ? [d.door.x + 0.5, d.door.y - 0.5] : [0, 0];
}

export interface Objective {
  color: KeyColor;
  action: 'find' | 'open' | 'escape' | 'boss';
  text: string;
  hint: string;
}

/** The room the nugget must reach to win, when the level has one (Level 2). */
export function goalRoom(state: GameState) {
  const g = state.level.goal;
  if (g === 'frontDoor') return null;
  for (const m of state.maps) {
    const room = m.def.rooms.find((r) => r.id === g);
    if (room) return { floor: m.def.id, room };
  }
  return null;
}

export function currentObjective(state: GameState): Objective | null {
  const goal = goalRoom(state);
  for (const color of state.level.keyOrder) {
    if (state.unlocked.has(color)) {
      if (color === 'gold' && state.boss) {
        const b = bossDef(state);
        if (b.farmer) {
          const tractor = state.boss.phase === 1;
          return {
            color, action: 'boss',
            text: tractor ? 'Squirt ketchup at the tractor!' : 'Squirt ketchup at the Farmer!',
            hint: tractor
              ? 'The Farmer is on his tractor, and it is FAST. When it revs up, get out of the red lane: it charges straight ahead and crashes into the fence. Squirt it while the Farmer is dizzy!'
              : 'The Farmer swings his rake out along the red line. Step aside or DASH through it! If the rake hooks you, press DASH again and again to wriggle free before he pulls you in for a bite!',
          };
        }
        return { color, action: 'boss', text: `Squirt ketchup at ${b.the}!`, hint: `${state.difficulty === 'easy' ? `Squirt away: on Easy the ketchup flies at ${b.the} by itself.` : `Face ${b.the} and squirt: the ketchup goes the way you are facing.`} Dodge the ${b.throws}, stay out of the red ring, and when the bottle is empty grab the new one that appears.${b.stamp ? ' When the Manager slams the FIRED stamp, DASH through the shock wave!' : ''}` };
      }
      if (color === 'gold' && goal?.room.outdoor) {
        return { color, action: 'escape', text: `Run out to the ${goal.room.name}!`, hint: `The gate is open. Run through it to the ${goal.room.name} and freedom!` };
      }
      if (color === 'gold' && goal) {
        return { color, action: 'escape', text: `Get into the ${goal.room.name}!`, hint: `The door is open. Run into the ${goal.room.name}!` };
      }
      if (color === 'gold') {
        return { color, action: 'escape', text: 'Run out the front door!', hint: 'The front door is open. Run outside to freedom!' };
      }
      continue;
    }
    const label = KEY_INFO[color].label;
    if (!state.held.has(color)) {
      const k = state.keys.find((k) => k.color === color)!;
      return {
        color,
        action: 'find',
        text: `Find the ${label} key`,
        hint: `The ${label} key is in the ${roomNameOf(state, k.floor, k.x, k.y)} (${state.maps[k.floor].def.name}).`,
      };
    }
    if (color === 'gold' && goal?.room.outdoor) return { color, action: 'open', text: 'Open the Gold farm gate!', hint: `The Gold gate at the bottom of the ${roomNameOf(state, 0, ...doorSpot(state, 'gold'))} leads out to the ${goal.room.name}.` };
    if (color === 'gold' && goal) return { color, action: 'open', text: `Open the ${goal.room.name}!`, hint: `The Gold door leads to the ${goal.room.name}.` };
    if (color === 'gold') return { color, action: 'open', text: 'Open the Gold front door!', hint: 'The front door is at the bottom of the Front Hall (Ground Floor).' };
    const dr = doorRoom(state, color)!;
    // fenced-in places on the farm have gates, not doors
    const door = dr.room.outdoor ? 'gate' : 'door';
    const p = state.player;
    const inside = p.floor === dr.floor && state.maps[p.floor].roomAt(p.pos.x, p.pos.y)?.id === dr.room.id;
    return {
      color,
      action: 'open',
      text: `Open the ${label} ${door}`,
      hint: inside
        ? `The ${label} ${door} is the way out of the ${dr.room.name}.`
        : `The ${label} ${door} leads to the ${dr.room.name} (${state.maps[dr.floor].def.name}).`,
    };
  }
  return null;
}

// ---------------------------------------------------------------- update

export function update(state: GameState, input: Input, dt: number) {
  state.events = [];
  if (state.status === 'won' || state.status === 'gameover' || state.status === 'bossIntro') return;
  if (state.status === 'boss') {
    updateBossFight(state, input, dt);
    return;
  }

  if (state.status === 'intro') {
    state.statusTimer -= dt;
    if (state.statusTimer <= 0) state.status = 'playing';
    return;
  }

  if (state.status === 'caught') {
    state.statusTimer -= dt;
    if (state.statusTimer <= 0) {
      if (state.lives <= 0) {
        state.status = 'gameover';
        state.events.push({ type: 'gameover' });
      } else respawn(state);
    }
    return;
  }

  state.time += dt;
  state.lockedCd = Math.max(0, state.lockedCd - dt);
  state.mudCd = Math.max(0, state.mudCd - dt);
  state.alarmCd = Math.max(0, state.alarmCd - dt);
  updateFeast(state, dt);
  updatePlayer(state, input, dt);
  if (state.status !== 'playing') return;
  for (const c of state.chasers) updateChaser(state, c, dt);
  if (state.status === 'playing' && state.level.carts) updateCarts(state, dt);
}

/** True once every easter egg is found and the nugget rain is charged. */
export function canFeast(state: GameState) {
  return state.level.secrets === 'rain' && state.secrets.size === secretsFor(state.level.id).length && state.feastCd <= 0 && state.feastTime <= 0
    && (state.status === 'playing' || state.status === 'caught');
}

/**
 * Chicken nuggets rain from the ceiling on every floor. The whole family stops
 * chasing and goes to eat them for FEAST_TIME seconds.
 */
export function startFeast(state: GameState, rand: () => number = state.rand) {
  if (!canFeast(state)) return false;
  state.feastTime = FEAST_TIME;
  state.feastCd = FEAST_RECHARGE;
  state.food = [];
  const drop = (floor: number, cx: number, cy: number, n: number, spread: number) => {
    const map = state.maps[floor];
    for (let i = 0, tries = 0; i < n && tries < n * 30; tries++) {
      const x = cx + (rand() * 2 - 1) * spread, y = cy + (rand() * 2 - 1) * spread;
      if (!map.walkableForFamily(Math.floor(x), Math.floor(y), state.unlocked) || map.isStairs(Math.floor(x), Math.floor(y))) continue;
      state.food.push({ floor, x, y, drop: 0.2 + rand() * 1.6, eaten: false });
      i++;
    }
  };
  for (const c of state.chasers) drop(c.floor, c.pos.x, c.pos.y, 4, 2.5);
  const p = state.player;
  drop(p.floor, p.pos.x, p.pos.y, 10, 4.5);
  for (const m of state.maps) drop(m.def.id, m.w / 2, m.h / 2, 8, Math.max(m.w, m.h) / 2);
  for (const c of state.chasers) {
    if (c.mode === 'chase' || c.mode === 'alert') state.events.push({ type: 'lost', id: c.def.id });
    c.mode = 'feast';
    c.path = [];
    c.timer = 0.6; // look up in surprise first
    c.seesPlayer = false;
  }
  state.events.push({ type: 'feast' });
  return true;
}

/**
 * Level 2: the nugget found the cart, the grapes and the box, so the whole staff
 * is named Employee of the Month. They are so happy that they forget all about
 * the nugget for the rest of the level and just wander around beaming.
 */
export function employeeOfTheMonth(state: GameState, event: 'employeeOfMonth' | 'stampede' = 'employeeOfMonth') {
  if (state.happy) return;
  state.happy = true;
  for (const c of state.chasers) {
    if (c.mode === 'chase' || c.mode === 'alert') state.events.push({ type: 'lost', id: c.def.id });
    if (c.mode !== 'patrol') { c.mode = 'patrol'; c.path = []; c.pause = 1.2; c.lookBase = c.facing; }
    c.seesPlayer = false;
    c.lastSeen = null;
  }
  state.events.push({ type: event });
}

/**
 * Level 3: the nugget found the crow, the chocolate milk, the chick and the piggy,
 * so every animal on the farm breaks out at once. The Farmer, Hank and the dogs are
 * so busy running after cows, pigs and hens that they forget all about the nugget
 * for the rest of the level.
 */
export function animalStampede(state: GameState) {
  employeeOfTheMonth(state, 'stampede');
}

/** Marks an easter egg found, and sets off the level's reward once they are all found. */
function findSecret(state: GameState, id: SecretId, x: number, y: number) {
  if (state.secrets.has(id)) return;
  state.secrets.add(id);
  state.events.push({ type: 'secret', id, x, y });
  if (state.secrets.size !== secretsFor(state.level.id).length) return;
  if (state.level.secrets === 'employee') employeeOfTheMonth(state);
  else if (state.level.secrets === 'stampede') animalStampede(state);
}

function updateFeast(state: GameState, dt: number) {
  state.feastCd = Math.max(0, state.feastCd - dt);
  for (const f of state.food) f.drop = Math.max(0, f.drop - dt);
  if (state.feastTime <= 0) return;
  state.feastTime -= dt;
  if (state.feastTime <= 0) {
    state.feastTime = 0;
    state.food = state.food.filter((f) => !f.eaten);
    for (const c of state.chasers) {
      if (c.mode !== 'feast') continue;
      c.mode = 'search';
      c.timer = 1.2;
      c.lookBase = c.facing;
      c.path = [];
    }
    state.events.push({ type: 'feastEnd' });
  }
}

function updateFeaster(state: GameState, c: Chaser, dt: number) {
  c.seesPlayer = false;
  c.moving = false;
  if (c.timer > 0) {
    c.timer -= dt; // chewing (or looking up at the rain)
    return;
  }
  const near = state.food
    .filter((f) => !f.eaten && f.drop <= 0 && f.floor === c.floor)
    .sort((a, b) => Math.hypot(a.x - c.pos.x, a.y - c.pos.y) - Math.hypot(b.x - c.pos.x, b.y - c.pos.y));
  const food = near[0];
  if (!food) return;
  const d = Math.hypot(food.x - c.pos.x, food.y - c.pos.y);
  if (d < 0.75) {
    food.eaten = true;
    c.timer = 1.3;
    c.path = [];
    c.facing = Math.atan2(food.y - c.pos.y, food.x - c.pos.x);
    state.events.push({ type: 'chomp', id: c.def.id, floor: c.floor, x: food.x, y: food.y });
    return;
  }
  c.pathTimer -= dt;
  if (!c.path.length || c.pathTimer <= 0) {
    c.path = pathTo(state, c, food) ?? [];
    c.pathTimer = 0.5;
    if (!c.path.length) { food.eaten = true; return; } // out of reach: someone else's problem
  }
  followPath(state, c, c.def.chaseSpeed * 0.75, dt);
}

function respawn(state: GameState) {
  const p = state.player;
  // In the store the staff put the nugget back on the frozen food shelf; on the farm, back in the pen.
  const back = state.level.shelf ?? state.checkpoint;
  p.floor = back.floor;
  p.pos = { x: back.x, y: back.y };
  p.invuln = INVULN_TIME;
  p.dashTime = 0;
  p.slip = 0;
  state.carts = [];
  for (const c of state.chasers) if (c.floor === p.floor) Object.assign(c, makeChaser(c.def, c.floor));
  if (state.feastTime > 0) for (const c of state.chasers) { c.mode = 'feast'; c.path = []; c.timer = 0; }
  state.status = 'playing';
  state.caughtBy = null;
  state.events.push({ type: 'respawn' });
}

function updatePlayer(state: GameState, input: Input, dt: number) {
  const p = state.player;
  const map = state.maps[p.floor];
  p.invuln = Math.max(0, p.invuln - dt);
  p.dashCd = Math.max(0, p.dashCd - dt);
  p.dashTime = Math.max(0, p.dashTime - dt);

  let mx = input.mx, my = input.my;
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }
  p.moving = len > 0.1;
  if (!p.stairsArmed) {
    if (!p.moving || mx * p.arriveDir.x + my * p.arriveDir.y < 0.7) p.stairsArmed = true;
    else {
      // Just came off the stairs, turned around to face the room. Still holding the
      // direction we climbed in would walk straight back onto the stairs, so wait
      // until the player lets go or picks a new direction.
      mx = 0;
      my = 0;
      p.moving = false;
    }
  }

  // Sliding on a spill: no steering until the slide runs out (or hits something).
  if (p.slip > 0) {
    p.slip -= dt;
    const walk = (x: number, y: number) => map.walkableForPlayer(x, y, state.unlocked);
    const sp = PLAYER_SPEED * SLIP_SPEED * Math.max(0.35, Math.min(1, p.slip / SLIP_TIME + 0.35));
    if (!moveCircle(walk, p.pos, p.slipDir.x * sp * dt, p.slipDir.y * sp * dt, PLAYER_RADIUS)) p.slip = 0;
    p.facing += dt * 13; // spinning
    mx = 0; my = 0;
    p.moving = false;
  }

  if (input.dash && p.dashCd <= 0 && p.moving) {
    p.dashTime = DASH_TIME;
    p.dashCd = DASH_COOLDOWN;
    state.events.push({ type: 'dash' });
    // Easter egg (Level 3): dash in the mud three times and a muddy piggy jumps in with you
    const mud = state.level.secrets ? secretsFor(state.level.id).find((sd) => sd.mudDashes && sd.floor === p.floor) : undefined;
    if (mud && !state.secrets.has(mud.id) && map.isMud(Math.floor(p.pos.x), Math.floor(p.pos.y))) {
      state.mudDashes++;
      state.events.push({ type: 'mudDash', count: state.mudDashes, x: p.pos.x, y: p.pos.y });
      if (state.mudDashes >= mud.mudDashes!) findSecret(state, mud.id, p.pos.x, p.pos.y);
    }
  }

  const mudTx = Math.floor(p.pos.x), mudTy = Math.floor(p.pos.y);
  const wasInMud = p.inMud;
  p.inMud = map.isMud(mudTx, mudTy);
  if (p.inMud && !wasInMud && p.moving) {
    if (state.mudCd <= 0) state.events.push({ type: 'mud', x: p.pos.x, y: p.pos.y });
    state.mudCd = 4;
  }

  if (p.moving) {
    const speed = PLAYER_SPEED * (p.dashTime > 0 ? DASH_MULT : 1) * (p.inMud ? MUD_SPEED : 1);
    p.facing = lerpAngle(p.facing, Math.atan2(my, mx), dt * 14);
    const walk = (x: number, y: number) => map.walkableForPlayer(x, y, state.unlocked);
    moveCircle(walk, p.pos, mx * speed * dt, my * speed * dt, PLAYER_RADIUS);
    p.walkPhase += dt * speed * 3.2;

    // Bumping into a locked door: open it if we carry the matching key.
    const nl = Math.hypot(mx, my) || 1;
    const probe = { x: p.pos.x + (mx / nl) * (PLAYER_RADIUS + 0.2), y: p.pos.y + (my / nl) * (PLAYER_RADIUS + 0.2) };
    const door = map.door(Math.floor(probe.x), Math.floor(probe.y));
    if (door && !state.unlocked.has(door.color)) {
      if (state.held.has(door.color)) {
        state.unlocked.add(door.color);
        state.checkpoint = { floor: p.floor, x: p.pos.x, y: p.pos.y };
        state.events.push({ type: 'unlock', color: door.color, x: door.x + 0.5, y: door.y + 0.5 });
      } else if (state.lockedCd <= 0) {
        state.lockedCd = 1.6;
        state.events.push({ type: 'locked', color: door.color });
      }
    }
  }

  // Easter eggs
  if (state.level.secrets) {
    const all = secretsFor(state.level.id);
    for (const sd of all) {
      if (sd.mudDashes || state.secrets.has(sd.id) || !touchingSecret(sd, p.floor, p.pos, PLAYER_RADIUS)) continue;
      const c = closestPoint(sd, p.pos);
      findSecret(state, sd.id, c.x, c.y);
    }
  }

  // Keys
  for (const k of state.keys) {
    if (k.taken || k.floor !== p.floor) continue;
    if (Math.hypot(k.x - p.pos.x, k.y - p.pos.y) < 0.62) {
      k.taken = true;
      state.held.add(k.color);
      state.events.push({ type: 'key', color: k.color, x: k.x, y: k.y });
    }
  }

  const tx = Math.floor(p.pos.x), ty = Math.floor(p.pos.y);
  p.hidden = map.isHide(tx, ty);

  // Stepping onto a water spill: whoosh!
  if (p.slip <= 0 && p.moving && map.isSpill(tx, ty)) {
    const l = Math.hypot(mx, my) || 1;
    p.slip = SLIP_TIME;
    p.slipDir = { x: mx / l, y: my / l };
    p.dashTime = 0;
    state.events.push({ type: 'slip', x: p.pos.x, y: p.pos.y });
    // the splash is loud: staff close by turn to look (unless they are busy being Employee of the Month)
    if (!state.happy) for (const c of state.chasers) {
      if (c.floor !== p.floor || Math.hypot(c.pos.x - p.pos.x, c.pos.y - p.pos.y) > SPLASH_RANGE) continue;
      if (c.mode === 'patrol' || c.mode === 'return' || c.mode === 'search') {
        c.mode = 'search';
        c.timer = 1.6;
        c.path = [];
        c.lookBase = Math.atan2(p.pos.y - c.pos.y, p.pos.x - c.pos.x);
        c.facing = c.lookBase;
      }
    }
  }

  // Laser tripwires: walk into a beam while it is on and the alarm goes off. Everyone close by
  // comes running to where it went off (the nugget gets away if it hides or runs).
  if (p.invuln <= 0 && state.alarmCd <= 0 && map.isLaserOn(tx, ty, state.time)) soundAlarm(state);

  // Level 2: made it into the Manager's Office (where the Manager catches the nugget snooping);
  // Level 3: out of the farm gate onto the country road (free!);
  // Level 1: out through the front door (where Uncle Gus is waiting)
  const goal = goalRoom(state);
  const door = map.door(tx, ty);
  const inGoal = !!goal && p.floor === goal.floor && map.roomAt(p.pos.x, p.pos.y)?.id === goal.room.id;
  const outFront = !goal && !!door && door.color === 'gold' && state.unlocked.has('gold') && p.pos.y > ty + 0.45;
  if (inGoal || outFront) {
    p.moving = false;
    if (state.noBoss) {
      state.status = 'won';
      state.events.push({ type: 'win' });
    } else {
      state.status = 'bossIntro';
      state.boss = makeBoss(state);
      state.shots = [];
      state.carts = [];
      p.pos = { ...bossDef(state).entry };
      p.facing = Math.PI / 2;
      state.events.push({ type: 'bossIntro' });
    }
    return;
  }

  // Stairs
  const stairs = map.isStairs(tx, ty);
  if (stairs && p.stairsArmed) {
    const to = p.floor + (stairs === 'up' ? 1 : -1);
    const dest = state.maps[to]?.def;
    const arrive = stairs === 'up' ? dest?.arriveFromBelow : dest?.arriveFromAbove;
    if (dest && arrive) {
      for (const c of state.chasers) {
        if (c.floor === p.floor && (c.mode === 'chase' || c.mode === 'alert')) {
          c.mode = 'search';
          c.timer = 2.5;
          c.seesPlayer = false;
        }
      }
      p.floor = to;
      p.pos = { x: arrive[0] + 0.5, y: arrive[1] + 0.5 };
      p.invuln = Math.max(p.invuln, 0.8);
      p.stairsArmed = false;
      p.arriveDir = { x: mx, y: my };
      p.facing = awayFromStairs(state.maps[to], p.pos) ?? p.facing + Math.PI;
      state.checkpoint = { floor: to, x: p.pos.x, y: p.pos.y };
      state.events.push({ type: 'floor', floor: to });
    }
  }
}

/** BEEP BEEP: a laser tripwire went off where the nugget is standing. */
export function soundAlarm(state: GameState) {
  const p = state.player;
  state.alarmCd = ALARM_COOLDOWN;
  state.alarms++;
  state.events.push({ type: 'alarm', x: p.pos.x, y: p.pos.y, floor: p.floor });
  for (const c of state.chasers) {
    if (c.floor !== p.floor || Math.hypot(c.pos.x - p.pos.x, c.pos.y - p.pos.y) > ALARM_RANGE) continue;
    if (c.mode === 'patrol' || c.mode === 'return' || c.mode === 'search') {
      c.mode = 'chase';
      c.lastSeen = { x: p.pos.x, y: p.pos.y };
      c.sinceSeen = 0;
      c.pause = 0;
      c.path = [];
      c.pathTimer = 0;
    }
  }
}

/**
 * Where a family member wanders next: usually one of their usual spots (in any
 * order), sometimes a random spot around their part of the house.
 */
function pickWander(state: GameState, c: Chaser): Vec[] {
  const r = state.rand;
  const map = state.maps[c.floor];
  const wps = c.def.waypoints;
  const here = { x: Math.floor(c.pos.x), y: Math.floor(c.pos.y) };
  const xs = wps.map((w) => w[0]), ys = wps.map((w) => w[1]);
  const box = { x0: Math.min(...xs) - 3, x1: Math.max(...xs) + 3, y0: Math.min(...ys) - 3, y1: Math.max(...ys) + 3 };
  for (let tries = 0; tries < 12; tries++) {
    let tx: number, ty: number;
    if (r() < 0.55) {
      const i = Math.floor(r() * wps.length);
      if (i === c.wp && wps.length > 1) continue;
      [tx, ty] = wps[i];
      c.wp = i;
    } else {
      tx = Math.floor(box.x0 + r() * (box.x1 - box.x0 + 1));
      ty = Math.floor(box.y0 + r() * (box.y1 - box.y0 + 1));
      if (!map.walkableForFamily(tx, ty, state.unlocked) || map.isStairs(tx, ty)) continue;
    }
    if (Math.abs(tx - here.x) + Math.abs(ty - here.y) < 3) continue;
    const path = pathTo(state, c, { x: tx + 0.5, y: ty + 0.5 });
    const last = path?.[path.length - 1];
    // Only exact, reasonably short trips: no wandering behind locked doors or across the whole house.
    if (path && last && Math.floor(last.x) === tx && Math.floor(last.y) === ty && path.length < 40) return path;
  }
  return [];
}

/** Facing angle pointing from the nearby stairs toward `pos`: into the room. */
function awayFromStairs(map: FloorMap, pos: Vec): number | null {
  let sx = 0, sy = 0, n = 0;
  for (let y = Math.floor(pos.y) - 3; y <= Math.floor(pos.y) + 3; y++)
    for (let x = Math.floor(pos.x) - 3; x <= Math.floor(pos.x) + 3; x++)
      if (map.isStairs(x, y)) { sx += x + 0.5; sy += y + 0.5; n++; }
  if (!n) return null;
  return Math.atan2(pos.y - sy / n, pos.x - sx / n);
}

function pathTo(state: GameState, c: Chaser, target: Vec): Vec[] | null {
  const map = state.maps[c.floor];
  const walk = (x: number, y: number) => map.walkableForFamily(x, y, state.unlocked);
  const sx = Math.floor(c.pos.x), sy = Math.floor(c.pos.y);
  const tx = Math.floor(target.x), ty = Math.floor(target.y);
  // Target may be under a table or on the stairs: aim for the closest tile a person can stand on.
  for (let ring = 0; ring <= 2; ring++) {
    let best: Vec[] | null = null;
    for (let dy = -ring; dy <= ring; dy++)
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const p = findPath(map.w, map.h, walk, sx, sy, tx + dx, ty + dy);
        if (p && (!best || p.length < best.length)) best = p;
      }
    if (best) return best;
  }
  return null;
}

function followPath(state: GameState, c: Chaser, speed: number, dt: number) {
  const map = state.maps[c.floor];
  c.moving = false;
  if (!c.path.length) return true;
  const next = c.path[0];
  const dx = next.x - c.pos.x, dy = next.y - c.pos.y;
  const d = Math.hypot(dx, dy);
  const stepLen = speed * dt;
  if (d <= stepLen + 0.02) {
    c.pos.x = next.x;
    c.pos.y = next.y;
    c.path.shift();
  } else {
    const walk = (x: number, y: number) => map.walkableForFamily(x, y, state.unlocked);
    if (!moveCircle(walk, c.pos, (dx / d) * stepLen, (dy / d) * stepLen, FAMILY_RADIUS * 0.8)) {
      // Stuck (a door changed or something) — snap along the path.
      c.pos.x += (dx / d) * stepLen;
      c.pos.y += (dy / d) * stepLen;
    }
  }
  c.facing = lerpAngle(c.facing, Math.atan2(dy, dx), dt * 8);
  c.moving = true;
  c.walkPhase += dt * speed * 3;
  return c.path.length === 0;
}

function updateChaser(state: GameState, c: Chaser, dt: number) {
  if (c.mode === 'feast') return updateFeaster(state, c, dt);
  const p = state.player;
  const s = state.settings;
  const sameFloor = p.floor === c.floor;
  const viewer = {
    pos: c.pos,
    facing: c.facing,
    range: c.def.visionRange * s.visionMult,
    fov: (Math.min(360, c.def.fovDeg * (c.def.fovDeg >= 360 ? 1 : s.visionMult)) * Math.PI) / 180,
  };
  const sees = !state.happy &&
    sameFloor && !p.hidden && p.invuln <= 0 && canSee(state.maps[c.floor], state.unlocked, viewer, p.pos);
  c.seesPlayer = sees;
  if (sees) {
    c.lastSeen = { x: p.pos.x, y: p.pos.y };
    c.sinceSeen = 0;
    if (c.mode === 'patrol' || c.mode === 'return' || c.mode === 'search') {
      c.mode = 'alert';
      c.timer = s.alertDelay;
      c.path = [];
      state.timesSpotted++;
      state.events.push({ type: 'alert', id: c.def.id });
    }
  }

  switch (c.mode) {
    case 'patrol': {
      const r = state.rand;
      if (c.pause > 0) {
        // Standing around, looking this way and that.
        c.pause -= dt;
        c.moving = false;
        c.facing = c.lookBase + Math.sin(c.pause * (1.8 + c.stride * 1.6) + c.walkPhase) * (0.5 + c.stride * 0.6);
        break;
      }
      if (!c.path.length) {
        c.path = pickWander(state, c);
        c.stride = 0.75 + r() * 0.55;
        if (!c.path.length) {
          c.pause = 0.6 + r() * 1.2;
          c.lookBase = c.facing;
          break;
        }
      }
      // Now and then stop mid-walk to look around, or change their mind and go somewhere else.
      if (r() < dt * 0.12) {
        c.pause = 0.5 + r() * 1.3;
        c.lookBase = c.facing + (r() - 0.5) * 2;
        if (r() < 0.5) c.path = [];
        break;
      }
      if (followPath(state, c, c.def.patrolSpeed * s.patrolMult * c.stride, dt)) {
        c.pause = r() < 0.25 ? 0.15 : 0.5 + r() * 2.2;
        c.lookBase = c.facing + (r() - 0.5) * 1.5;
      }
      break;
    }
    case 'alert': {
      c.moving = false;
      if (c.lastSeen) c.facing = lerpAngle(c.facing, Math.atan2(c.lastSeen.y - c.pos.y, c.lastSeen.x - c.pos.x), dt * 12);
      c.timer -= dt;
      if (c.timer <= 0) {
        c.mode = 'chase';
        c.pathTimer = 0;
      }
      break;
    }
    case 'chase': {
      if (!sees) c.sinceSeen += dt;
      const target = c.lastSeen!;
      const speed = c.def.chaseSpeed * s.chaseMult;
      const dist = Math.hypot(p.pos.x - c.pos.x, p.pos.y - c.pos.y);
      if (sees && dist < 1.6) {
        // Close enough to lunge straight at the nugget.
        const map = state.maps[c.floor];
        const walk = (x: number, y: number) => map.walkableForFamily(x, y, state.unlocked);
        const dx = p.pos.x - c.pos.x, dy = p.pos.y - c.pos.y;
        moveCircle(walk, c.pos, (dx / dist) * speed * dt, (dy / dist) * speed * dt, FAMILY_RADIUS * 0.8);
        c.facing = lerpAngle(c.facing, Math.atan2(dy, dx), dt * 12);
        c.moving = true;
        c.walkPhase += dt * speed * 3;
        c.path = [];
        c.pathTimer = 0;
      } else {
        c.pathTimer -= dt;
        if (c.pathTimer <= 0 || !c.path.length) {
          c.path = pathTo(state, c, target) ?? [];
          c.pathTimer = 0.25;
        }
        const arrived = followPath(state, c, speed, dt);
        if (!sees && (arrived || c.sinceSeen > c.def.giveUp)) {
          c.mode = 'search';
          c.timer = 2.4;
          c.lookBase = c.facing;
          state.events.push({ type: 'lost', id: c.def.id });
        }
      }
      // the farmer's rake reaches a bit further than an arm
      if (sameFloor && !p.hidden && p.invuln <= 0 && dist < PLAYER_RADIUS + FAMILY_RADIUS + 0.04 + (c.def.reach ?? 0)) {
        state.status = 'caught';
        state.statusTimer = CAUGHT_TIME;
        state.lives--;
        state.timesCaught++;
        state.caughtBy = c.def.name;
        state.events.push({ type: 'caught', by: c.def.id });
        for (const o of state.chasers) {
          if (o.floor === c.floor && o !== c) { o.mode = 'search'; o.timer = 1; }
        }
      }
      break;
    }
    case 'search': {
      c.moving = false;
      c.timer -= dt;
      c.facing = c.lookBase + Math.sin(c.timer * 3) * 1.3;
      if (c.timer <= 0) {
        c.mode = 'return';
        // Go back to the closest reachable patrol point.
        let best = 0, bestD = Infinity;
        c.def.waypoints.forEach((w, i) => {
          const d = Math.hypot(w[0] + 0.5 - c.pos.x, w[1] + 0.5 - c.pos.y);
          if (d < bestD) { bestD = d; best = i; }
        });
        c.wp = best;
        const w = c.def.waypoints[best];
        c.path = pathTo(state, c, { x: w[0] + 0.5, y: w[1] + 0.5 }) ?? [];
      }
      break;
    }
    case 'return': {
      if (followPath(state, c, c.def.patrolSpeed * s.patrolMult, dt)) {
        c.mode = 'patrol';
        c.pause = 0.8;
        c.lookBase = c.facing;
      }
      break;
    }
  }
}

/** Angle difference helper re-exported for the renderer. */
export { angleDiff };
