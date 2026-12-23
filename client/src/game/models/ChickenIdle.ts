import type * as THREE from 'three';
import { clamp, wrapAngle } from '@game/shared';
import type { Chicken } from './Chicken';

/**
 * How a chicken stands around on the menu. Real chickens hold their head dead still and then snap
 * it somewhere new; under that they breathe, blink and shift their weight, and every so often do
 * something: flick the tail, ruffle, scratch the ground, look their gun over. Everything runs on
 * random timers (nothing loops) and one thing at a time, each starting and ending at rest.
 */

const rand = (min: number, max: number) => min + Math.random() * (max - min);
/** Minimum-jerk ease: how muscles move something from rest to rest. */
const mj = (k: number) => k * k * k * (10 - 15 * k + 6 * k * k);
/** A bump that leaves and returns to 0 smoothly. */
const env = (k: number) => Math.sin(Math.PI * clamp(k, 0, 1)) ** 2;

class Spring {
  x = 0;
  private v = 0;
  constructor(private readonly k: number, private readonly c: number) {}
  step(target: number, dt: number): number {
    this.v += ((target - this.x) * this.k - this.v * this.c) * dt;
    return (this.x += this.v * dt);
  }
  push(amount: number): void {
    this.x += amount;
  }
}

type Action = 'shift' | 'tail' | 'ruffle' | 'scratch' | 'inspect';
/** How often each happens and how long it takes (seconds). */
const ACTIONS: Record<Action, { every: readonly [number, number]; length: number }> = {
  shift: { every: [5, 11], length: 0.9 },
  tail: { every: [8, 20], length: 0.6 },
  ruffle: { every: [25, 50], length: 0.65 },
  scratch: { every: [35, 70], length: 2.3 },
  inspect: { every: [45, 90], length: 2.4 },
};
/** Rest between two actions (seconds). */
const REST = 4;
const HOP = { startle: 0.07, air: 0.27, height: 0.09 };
/** The mouse has to travel this far (px) before the chicken looks at it, and gets bored after a few looks. */
const NOTICE_PX = 80;
const LOOKS = 3;

export interface IdleInput {
  /** World yaw towards the camera, 0 = straight ahead of the scene. */
  camera: number;
  /** Finding a match: gun shouldered, eyes on you. */
  ready: boolean;
  /** Wind right now, about -1..1: the tail and wattles give a little. */
  wind: number;
  /** prefers-reduced-motion: just breathing, blinking and a rare look around. */
  still: boolean;
}

export class ChickenIdle {
  /** Turned away from its usual stance (dragging), in radians; it steps back by itself. */
  turned = 0;
  private t = rand(0, 100);
  // Gaze, in scene yaw, so the head stays put while the body turns under it.
  private readonly at = { yaw: 0, pitch: 0, roll: 0 };
  private from = { yaw: 0, pitch: 0, roll: 0 };
  private to = { yaw: 0, pitch: 0, roll: 0 };
  private saccade = 1;
  private saccadeLength = 0.1;
  private holdUntil = 0;
  private cursor: { x: number; y: number } | null = null;
  private travel = 0;
  private looks = 0;
  private boredUntil = 0;
  private blinkAt = this.t + rand(1, 4);
  private blinkStart = -1;
  private blinkAgain = false;
  private breath = Math.random();
  private breathLength = 2.6;
  private action: Action | null = null;
  private actionAt = 0;
  private quietUntil = this.t + rand(1, 5);
  private readonly due = Object.fromEntries(Object.entries(ACTIONS).map(([a, d]) => [a, this.t + rand(d.every[0] * 0.5, d.every[1])])) as Record<Action, number>;
  private lean: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
  private stepsFoot = false;
  private reactAt = -1000;
  private landed = true;
  private dragAt = -1000;
  private turnFrom = 0;
  private turnTo = 0;
  private turnAt = -1;
  private foot = 0;
  private readonly weight = new Spring(25, 10);
  private readonly gunLag = new Spring(90, 12);
  private readonly tail = new Spring(180, 14);
  private readonly wattleX = new Spring(220, 7);
  private readonly wattleZ = new Spring(220, 7);
  private readonly aim = new Spring(144, 24);
  private readonly dip = new Spring(260, 18);

  constructor(private readonly chicken: Chicken) {
    const { gunPivot, wingL, wingR, headGroup } = chicken.rig;
    for (const o of [gunPivot, wingL, wingR, headGroup]) o.rotation.order = 'YXZ';
  }

  /** The mouse moved over the page: `x`, `y` in -1..1 from the chicken's head, `px` how far. */
  pointer(x: number, y: number, px: number): void {
    this.cursor = { x, y };
    this.travel += px;
  }

  /** Dragged: the body turns with the mouse. */
  turn(by: number): void {
    this.turned = wrapAngle(this.turned + by);
    this.dragAt = this.t;
    this.turnAt = -1;
  }

  /** Clicked: a startled hop, wings out, and a hard look at you with one eye. */
  react(): void {
    if (this.t - this.reactAt < 0.45) return;
    this.reactAt = this.t;
    this.landed = false;
    this.action = null;
  }

  /** Call after `chicken.animate`; `facing` is the stance's scene yaw. */
  update(dt: number, facing: number, input: IdleInput): void {
    // Springs need short steps: a slow frame is cut into a few.
    const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
    for (let i = 0; i < steps; i++) this.step(dt / steps, facing, input);
  }

  private step(dt: number, facing: number, input: IdleInput): void {
    const t = (this.t += dt);
    const rig = this.chicken.rig;
    const steps = this.stepBack(t);
    const body = facing + this.turned;
    this.chicken.root.rotation.y = Math.PI + body;

    // ---- What it's doing.
    if (!input.still && !this.action && !input.ready && t > this.quietUntil && t - this.reactAt > 3) this.begin(t);
    const p = this.action ? (t - this.actionAt) / ACTIONS[this.action].length : 0;
    if (this.action && p >= 1) {
      if (this.action === 'ruffle') this.blinkStart = t;
      this.action = null;
      this.quietUntil = t + REST;
    }
    const doing = (a: Action) => this.action === a;

    // ---- Eyes and head: still, then a snap.
    this.look(t, body, input);
    const before = { ...this.at };
    if (this.saccade < 1) {
      this.saccade = Math.min(1, this.saccade + dt / this.saccadeLength);
      const k = mj(this.saccade);
      for (const a of ['yaw', 'pitch', 'roll'] as const) this.at[a] = this.from[a] + (this.to[a] - this.from[a]) * k;
    }
    const lid = this.blink(t);

    // ---- Breathing: in for 40% of it, out for the rest.
    this.breath += dt / this.breathLength;
    if (this.breath >= 1) {
      this.breath -= 1;
      this.breathLength = 2.6 * rand(0.9, 1.1);
    }
    const air = (this.breath < 0.4 ? mj(this.breath / 0.4) : 1 - mj((this.breath - 0.4) / 0.6)) * (input.still ? 0.5 : 1);

    // ---- Click: startle, hop, land.
    const since = t - this.reactAt;
    const startle = env(since / (HOP.startle * 2.2));
    const inAir = clamp((since - HOP.startle) / HOP.air, 0, 1);
    const hop = input.still ? 0 : HOP.height * 4 * inAir * (1 - inAir);
    if (!this.landed && inAir >= 1) {
      this.landed = true;
      if (!input.still) this.dip.push(-0.025);
      this.lookAt(input.camera + (Math.random() < 0.5 ? 0.35 : -0.35), 0, 0, 1.5);
      this.to.roll = Math.sign(input.camera - this.to.yaw) * 0.24;
    }
    const flap = input.still ? 0 : env((since - 0.03) / 0.45);
    const beak = since < 0.18 ? Math.sin((since / 0.18) * Math.PI) * 0.2 : 0;

    // ---- One-off moves, each an offset that starts and ends at 0.
    const ruffle = doing('ruffle') ? env(p) : 0;
    const shake = Math.sin(t * 2 * Math.PI * 9);
    const inspect = doing('inspect') ? Math.sin(p * Math.PI) : 0;
    const scratch = doing('scratch') ? this.scratch(t - this.actionAt) : null;
    const lift = doing('shift') && this.stepsFoot ? Math.sin(Math.PI * clamp((p - 0.2) / 0.25, 0, 1)) * 0.04 : 0;

    const roll = this.weight.step(input.still ? 0 : scratch ? 0.028 : this.lean * 0.028, dt);
    const aim = this.aim.step(input.ready ? 1 : 0, dt);
    const rest = 1 - aim;
    const dip = this.dip.step(0, dt);

    // ---- Write every joint once.
    rig.pose.position.y = hop;
    rig.bodyPivot.position.y = dip - 0.03 * startle;
    rig.bodyPivot.rotation.set(-0.08 * aim, -0.3 * aim + 0.05 * shake * ruffle, roll * rest);
    const swell = 1 + 0.02 * air + 0.035 * ruffle;
    rig.body.scale.set(swell, 0.9 * swell, 1.15 * swell);
    rig.breast.scale.set(1.08 * swell, 1.02 * swell, 0.95 * swell);

    const headYaw = clamp(wrapAngle(this.at.yaw - body), -1.1, 1.1);
    rig.headGroup.rotation.set(this.at.pitch + 0.2 * startle, headYaw, this.at.roll + 0.09 * shake * (doing('ruffle') ? env((p - 0.18) / 0.82) : 0));
    rig.headGroup.position.y = rig.neckHeight + 0.03 * startle + dip * 0.5;

    const wx = this.wattleX.step(input.still ? 0 : input.wind * 0.08, dt);
    const wz = this.wattleZ.step(0, dt);
    this.wattleX.push(-0.6 * (this.at.pitch - before.pitch));
    this.wattleZ.push(0.5 * (this.at.yaw - before.yaw));
    rig.wattles.rotation.set(clamp(wx, -0.35, 0.35), 0, clamp(wz, -0.35, 0.35));

    const flick = doing('tail') && t - this.actionAt < 0.09 ? -0.18 : 0;
    rig.tail.rotation.x = this.tail.step(flick * 2 + (input.still ? 0 : input.wind * 0.05), dt);
    rig.tail.rotation.y = 0.15 * shake * (doing('ruffle') ? env((p - 0.12) / 0.88) : 0);

    const beat = Math.sin(since * 2 * Math.PI * 9) * 0.5 + 0.5;
    // Wings a little out from the body, elbows back.
    rig.wingL.rotation.set(-0.85, -0.5 * rest, -(0.02 * air + 0.12 * ruffle + 0.9 * beat * flap));
    rig.wingR.rotation.set(-0.95, 0.5 * rest, 0.02 * air + 0.12 * ruffle + 0.35 * beat * flap);

    for (const [leg, side] of [[rig.legL, -1], [rig.legR, 1]] as const) {
      const unloaded = side === this.lean;
      leg.rotation.x = side === 1 && scratch ? scratch.swing : 0;
      leg.position.y = rig.hipHeight + (unloaded ? lift : 0) + (side === 1 && scratch ? scratch.lift : 0) + (steps.foot === side ? steps.lift : 0);
    }

    // The gun rests low across the belly and trails the body a little; shouldered, it points past you.
    rig.gunPivot.rotation.set(-0.3 * rest + 0.35 * inspect, 1.25 * rest - 0.35 * aim, this.gunLag.step(-0.6 * roll, dt));
    rig.gunPivot.position.set(0.12 + 0.18 * aim, 0.76 + 0.19 * aim + 0.12 * inspect, -0.66 + 0.38 * aim);
    rig.lowerBeak.rotation.x = rig.lowerBeakRest + beak;
    for (const l of rig.lids) {
      l.visible = lid > 0.02;
      l.rotation.x = 1.2 - 2.77 * lid;
    }
  }

  private begin(t: number): void {
    const ready = (Object.keys(this.due) as Action[]).filter((a) => t > this.due[a]).sort((a, b) => this.due[a] - this.due[b])[0];
    if (!ready) return;
    this.action = ready;
    this.actionAt = t;
    this.due[ready] = t + rand(...ACTIONS[ready].every);
    if (ready === 'shift') {
      this.lean = this.lean === 1 ? -1 : 1;
      this.stepsFoot = Math.random() < 0.4;
    } else if (ready === 'inspect') {
      this.chicken.inspect();
      this.lookAt(this.at.yaw, -0.35, 0, 1.8);
    }
  }

  /** Two quick rakes with the right foot, then a look at what turned up. */
  private scratch(s: number): { swing: number; lift: number } {
    if (s < 0.4) return { swing: 0, lift: 0 };
    for (const start of [0.4, 0.65]) {
      const u = s - start;
      const base = start === 0.4 ? 0 : -0.4;
      if (u < 0.14) return { swing: base + (0.35 - base) * mj(u / 0.14), lift: 0.05 * Math.sin((Math.PI * u) / 0.28) };
      if (u < 0.25) return { swing: 0.35 - 0.75 * mj((u - 0.14) / 0.11), lift: 0.05 * (1 - (u - 0.14) / 0.11) };
    }
    if (this.to.pitch > -0.4) this.lookAt(this.at.yaw - 0.25, -0.45, 0, 0.9);
    return { swing: -0.4 * (1 - mj(clamp((s - 0.9) / 0.2, 0, 1))), lift: 0 };
  }

  /** Aims the head somewhere (scene yaw), for at least `hold` seconds. */
  private lookAt(yaw: number, pitch: number, roll: number, hold: number): void {
    this.from = { ...this.at };
    this.to = { yaw, pitch, roll };
    const far = Math.max(Math.abs(yaw - this.at.yaw), Math.abs(pitch - this.at.pitch));
    this.saccade = 0;
    this.saccadeLength = clamp(0.07 + 0.11 * far, 0.08, 0.18);
    this.holdUntil = this.t + this.saccadeLength + hold;
    if (far > 0.25 && this.blinkStart < 0 && Math.random() < 0.35) this.blinkStart = this.t;
  }

  /** Where to look next, once the last look is over. */
  private look(t: number, body: number, input: IdleInput): void {
    if (this.saccade < 1) return;
    // The body was turned from under it: the head snaps after.
    if (Math.abs(wrapAngle(this.at.yaw - body)) > 0.95) {
      this.lookAt(body + clamp(wrapAngle(input.camera - body), -0.5, 0.5), 0, 0, 0.4);
      return;
    }
    if (input.ready && t > this.holdUntil) {
      this.lookAt(input.camera + rand(-0.06, 0.06), rand(-0.04, 0.04), 0, rand(0.8, 2));
      return;
    }
    if (this.cursor && !input.still && this.travel > NOTICE_PX && t > this.boredUntil && !this.action && t - this.reactAt > 2) {
      this.travel = 0;
      this.lookAt(input.camera + clamp(this.cursor.x * 0.9, -0.75, 0.55), clamp(this.cursor.y * 0.5, -0.35, 0.2), 0, rand(0.35, 0.6));
      if (++this.looks >= LOOKS) {
        this.looks = 0;
        this.boredUntil = t + rand(6, 12);
      }
      return;
    }
    if (t < this.holdUntil) return;
    const hold = input.still ? rand(6, 10) : 0.6 + 3 * Math.random() ** 2;
    if (Math.random() < 0.55) this.lookAt(input.camera + rand(-0.08, 0.08), rand(-0.05, 0.05), 0, hold);
    else if (Math.random() < 0.25) {
      // One eye on you: chickens see best sideways.
      const side = Math.random() < 0.5 ? 1 : -1;
      this.lookAt(input.camera - side * 0.35, 0, side * rand(0.18, 0.3), rand(1.2, 2.5));
    } else this.lookAt(input.camera + rand(-0.65, 0.5), rand(-0.2, 0.12), 0, hold);
  }

  /** How closed the eyes are, 0..1. */
  private blink(t: number): number {
    if (this.blinkStart < 0 && t > this.blinkAt) {
      this.blinkStart = t;
      this.blinkAgain = Math.random() < 0.12;
    }
    if (this.blinkStart < 0) return 0;
    const s = t - this.blinkStart;
    if (s < 0) return 0;
    if (s < 0.05) return s / 0.05;
    if (s < 0.08) return 1;
    if (s < 0.17) return 1 - (s - 0.08) / 0.09;
    this.blinkStart = this.blinkAgain ? t + 0.06 : -1;
    this.blinkAgain = false;
    this.blinkAt = t + rand(2.5, 7);
    return 0;
  }

  /** Let go of a drag and it turns back in small steps, lifting its feet. */
  private stepBack(t: number): { foot: 1 | -1 | 0; lift: number } {
    if (this.turnAt < 0) {
      if (Math.abs(this.turned) < 0.01 || t - this.dragAt < 2.5) return { foot: 0, lift: 0 };
      this.turnFrom = this.turned;
      this.turnTo = Math.abs(this.turned) <= 0.4 ? 0 : this.turned - Math.sign(this.turned) * 0.4;
      this.turnAt = t;
      this.foot++;
    }
    const k = (t - this.turnAt) / 0.28;
    this.turned = this.turnFrom + (this.turnTo - this.turnFrom) * mj(clamp(k, 0, 1));
    if (k >= 1.5) this.turnAt = -1;
    return { foot: this.foot % 2 ? 1 : -1, lift: 0.035 * Math.sin(Math.PI * clamp(k, 0, 1)) };
  }
}

/** The joints the idle moves (see Chicken.rig). */
export interface ChickenRig {
  pose: THREE.Group;
  bodyPivot: THREE.Group;
  headGroup: THREE.Group;
  neckHeight: number;
  hipHeight: number;
  tail: THREE.Group;
  wattles: THREE.Group;
  wingL: THREE.Group;
  wingR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  gunPivot: THREE.Group;
  body: THREE.Mesh;
  breast: THREE.Mesh;
  lowerBeak: THREE.Mesh;
  lowerBeakRest: number;
  lids: readonly THREE.Mesh[];
}
