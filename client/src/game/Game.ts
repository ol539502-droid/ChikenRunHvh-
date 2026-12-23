import type { MapZone } from '@game/shared';
import * as THREE from 'three';
import { nativeOn } from '../dev/skeet/visualValues';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { MAPS, type Appearance, type JoinSuccess, type MapId, type WeaponId } from '@game/shared';
import type { Network } from '../net/Network';
import { watchSettings, type Quality } from '../settings';
import { Hud } from '../ui/Hud';
import { AudioEngine, MENU_CLUCK_FILE } from './Audio';
import { Effects } from './Effects';
import { baseFov } from './CameraRig';
import { GameSession, type DevHooks } from './GameSession';
import { Input } from './Input';
import { Chicken } from './models/Chicken';
import { ChickenIdle } from './models/ChickenIdle';
import { defaultLook, mapLook, type WorldLook, bloodMoonLook } from './look';
import { Sky } from './Sky';
import { World } from './World';

/** Clamp long frames (tab switches, breakpoints) so the simulation doesn't try to catch up for seconds. */
/** How far the camera draws: everything by day; at night only a little past the fog. */
const DAY_VIEW = 400;
const NIGHT_VIEW = 48;
const MAX_FRAME_DT = 0.25;
const DEFAULT_LOOK_KEY = JSON.stringify(defaultLook());

/** Behind the title screen and the shop: a bare wall in the sun (MenuStage). */
const SHOWCASE_MAP: MapId = 'lobby';
/** The menu's shadows only have to cover a few metres, so they're crisp. */
const STAGE_SHADOW = 3.2;
const STAGE_FOCUS = new THREE.Vector3(0.4, 0.8, -0.8);
/** Frame cap outside a match. */
const MENU_FPS = 60;
/** The menu camera: how far away and how high, the height it looks at, and how far the chicken stands to the right (share of the half-width). */
const MENU_SHOT = { dist: 3.4, height: 0.885, look: 0.885, side: 0.28 };
const MENU_SHOT_TALL = { dist: 3.5, height: 0.9, look: 0.36, side: 0 };
/** How far the chicken stands turned away from the camera: towards the words beside it. */
const STANCE = -0.42;
/** Where party members stand: right (x) and back (z) of your chicken, and which way they face. */
const PARTY_SLOTS = [
  { x: 0.88, z: -0.55, yaw: -0.55 },
  { x: -0.86, z: -0.6, yaw: 0.1 },
  { x: 1.62, z: -0.75, yaw: -0.65 },
  { x: 0.4, z: -0.95, yaw: -0.3 },
] as const;

interface QualityPreset {
  /** Upper limit for the device pixel ratio. */
  pixelRatio: number;
  /** Shadow map resolution, 0 = no shadows. */
  shadowMap: number;
  /** Half-width of the sharp-shadow area around the camera, in metres. */
  shadowExtent: number;
  /** Grass and flowers, 0..1. */
  foliage: number;
  bloom: boolean;
  /** Image-based ambient light from the sky (otherwise a plain hemisphere light). */
  envLight: boolean;
  /** Gunfire and explosions light up their surroundings. */
  flashLights: boolean;
}

const QUALITY: Record<Quality, QualityPreset> = {
  low: { pixelRatio: 1, shadowMap: 0, shadowExtent: 0, foliage: 0, bloom: false, envLight: false, flashLights: false },
  medium: { pixelRatio: 1.5, shadowMap: 1024, shadowExtent: 26, foliage: 0.45, bloom: false, envLight: true, flashLights: true },
  high: { pixelRatio: 2, shadowMap: 2048, shadowExtent: 32, foliage: 1, bloom: true, envLight: true, flashLights: true },
};

export interface SessionCallbacks {
  /** Match reward: the new coin and XP totals. */
  onReward: (coins: number, xp: number) => void;
  /** The buy menu opened or closed (it frees the mouse). */
  onOverlay: () => void;
  onClosed: (reason: string) => void;
}

/** Owns the renderer, scene and main loop. Shows your chicken (menu or shop) between matches. */
export class Game {
  readonly input: Input;
  readonly audio = new AudioEngine();
  readonly hud: Hud;
  fps = 0;
  /** Developer tools hooked into every match (set by the app). */
  dev: DevHooks | null = null;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  /** Drawn after the world with a fresh depth buffer: the first-person gun, so it never clips into walls. */
  private readonly overlay = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(baseFov(), 1, 0.1, DAY_VIEW);
  private readonly sky: Sky;
  private environment: THREE.Texture;
  private environmentTarget: THREE.WebGLRenderTarget;
  private envScene: THREE.Scene;
  /** What the developer World tab set (white tints = unchanged), and what the map looks like by itself. */
  private userLook: WorldLook = defaultLook();
  private baseLook: WorldLook = mapLook(SHOWCASE_MAP);
  /** Zombie Apocalypse Blood Moon: 0 (normal night) to 1 (crimson). */
  private bloodMoon = 0;
  /** Inside a story event level: its own light (null: the map's). */
  private zoneLook: MapZone['look'] | null = null;
  private lookKey = '';
  private skyKey = '';
  private rebakeTimer: number | undefined;
  private world: World;
  private qualityId: Quality | null = null;
  private quality: QualityPreset = QUALITY.high;
  private composer: EffectComposer | null = null;
  private session: GameSession | null = null;
  private preview: Chicken | null = null;
  private previewIdle: ChickenIdle | null = null;
  private previewYaw = STANCE;
  private lastFrameTime: number | null = null;
  /** The player's chicken for the title screen (set by the app once the account is known). */
  private showcaseAppearance: Appearance | null = null;
  private showcaseWeapon: WeaponId = 'rifle';
  private showcase: Chicken | null = null;
  /** Everyone on the title screen: you first, then your party. */
  private idles: ChickenIdle[] = [];
  private menuClock = 0;
  /** The title-screen camera gives a little with the mouse. */
  private readonly lean = { x: 0, y: 0, vx: 0, vy: 0 };
  private readonly mouse = { x: 0, y: 0, inside: false, dragging: false };
  /** The title screen shows 'Searching': the chicken shoulders its gun. */
  menuReady = false;
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  /** Set by the app: a dialog covers the menu, so nothing needs drawing. */
  menuCovered: () => boolean = () => false;
  private party: Chicken[] = [];
  private partyLooks: Appearance[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly head = new THREE.Vector3();
  private fpsFrames = 0;
  private fpsWindowStart = 0;
  private readonly shadowFocus = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, hudContainer: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.info.autoReset = false;
    const gl = this.renderer.getContext();
    const gpu = gl.getExtension('WEBGL_debug_renderer_info');
    if (gpu) canvas.dataset.gpu = String(gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.add(this.camera);

    // The sky lights the scene too: bake it once into an environment map for soft ambient
    // light and reflections on metal, glass and golden skins.
    this.sky = new Sky(this.scene);
    this.envScene = this.sky.environmentScene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.environmentTarget = pmrem.fromScene(this.envScene, 0.02);
    this.environment = this.environmentTarget.texture;
    this.scene.environmentIntensity = 0.9;
    this.setupOverlay();
    pmrem.dispose();

    this.world = new World(this.scene, MAPS[SHOWCASE_MAP], this.renderer.capabilities.getMaxAnisotropy());
    this.input = new Input(canvas);
    this.hud = new Hud(hudContainer);

    window.addEventListener('resize', this.resize);
    window.addEventListener('pointermove', this.menuPointer);
    watchSettings((s) => {
      if (s.quality === this.qualityId) return;
      this.qualityId = s.quality;
      this.applyQuality(QUALITY[s.quality]);
    });
    this.renderer.setAnimationLoop(this.frame);
  }

  get activeSession(): GameSession | null {
    return this.session;
  }

  get ready(): Promise<void> {
    return this.world.ready;
  }

  startSession(net: Network, join: JoinSuccess, callbacks: SessionCallbacks): Promise<void> {
    this.endSession();
    this.setPreview(null);
    this.endShowcase();
    this.useMap(join.room.map);
    this.session = new GameSession({
      scene: this.scene,
      overlay: this.overlay,
      camera: this.camera,
      world: this.world,
      input: this.input,
      net,
      audio: this.audio,
      hud: this.hud,
      join,
      dev: this.dev ?? undefined,
      setZoneLook: (look) => {
        this.zoneLook = look;
        this.applyLook();
      },
      setBloodMoon: (amount) => {
        if (Math.abs(amount - this.bloodMoon) < 0.004 && amount !== 0) return;
        this.bloodMoon = amount;
        this.applyLook();
      },
      ...callbacks,
    });
    // A match uses the map's own light (or the developer World tab); the menus their warm one.
    this.applyLook();
    return this.world.ready;
  }

  endSession(): void {
    if (this.bloodMoon > 0 || this.zoneLook) {
      this.bloodMoon = 0;
      this.zoneLook = null;
      this.applyLook();
    }
    this.session?.dispose();
    this.session = null;
    this.applyLook();
    this.camera.fov = baseFov();
    this.camera.updateProjectionMatrix();
  }

  /** Shows (or hides, with null) a turntable chicken for the customize screen. */
  setPreview(appearance: Appearance | null, weapon: WeaponId | null = null): void {
    if (!appearance) {
      this.preview?.dispose();
      this.preview = null;
      return;
    }
    if (!this.preview) {
      this.endShowcase();
      this.useMap(SHOWCASE_MAP);
      this.preview = new Chicken(appearance);
      this.previewIdle = new ChickenIdle(this.preview);
      this.scene.add(this.preview.root);
    }
    this.preview.setAppearance(appearance);
    this.preview.setWeapon(weapon);
  }

  private useMap(id: MapId): void {
    if (this.world.map.id === id) return;
    this.world.dispose();
    this.world = new World(this.scene, MAPS[id], this.renderer.capabilities.getMaxAnisotropy());
    this.applyQuality(this.quality);
    // Some maps have their own light (the Graveyard is a night).
    const night = id === 'night';
    this.baseLook = mapLook(id);
    this.sky.setSun(this.world.sunDir);
    this.sky.root.visible = id !== SHOWCASE_MAP;
    this.overlaySun.position.copy(this.world.sunDir).multiplyScalar(10);
    // The night: nothing is drawn past the fog (it hides it anyway), and the gun in your hands
    // is lit like the world around it.
    this.camera.far = night ? NIGHT_VIEW : DAY_VIEW;
    this.camera.updateProjectionMatrix();
    this.sky.setReach(this.camera.far);
    this.overlayHemi.intensity = night ? 0.3 : 0.9;
    this.overlaySun.intensity = night ? 0.6 : 2.2;
    this.lookKey = '';
    this.applyLook();
  }

  /** Title screen: your party members (not you) stand next to your chicken, up to four. */
  setMenuParty(looks: readonly Appearance[]): void {
    this.partyLooks = looks.slice(0, PARTY_SLOTS.length);
    if (!this.showcase) return;
    while (this.party.length > this.partyLooks.length) this.party.pop()!.dispose();
    this.idles.length = Math.min(this.idles.length, 1 + this.party.length);
    this.partyLooks.forEach((look, i) => {
      let c = this.party[i];
      if (!c) {
        c = new Chicken(look);
        c.setWeapon('rifle');
        this.scene.add(c.root);
        this.party.push(c);
        this.idles.push(new ChickenIdle(c));
      }
      c.setAppearance(look);
    });
  }

  /** Title screen: dragging turns your chicken (it steps back round by itself a moment after). */
  turnMenuChicken(dx: number): void {
    this.idles[0]?.turn(dx * 0.012);
  }

  private menuPointer = (e: PointerEvent): void => {
    if (this.session) return;
    this.mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    this.mouse.y = 1 - (e.clientY / window.innerHeight) * 2;
    this.mouse.dragging = e.buttons !== 0;
    this.mouse.inside = e.pointerType === 'mouse';
    if (!this.showcase || !this.mouse.inside) return;
    // Everyone glances at the mouse, each from where they stand.
    const px = Math.hypot(e.movementX, e.movementY);
    [this.showcase, ...this.party].forEach((c, i) => {
      const head = this.head.copy(c.root.position).setY(1.3).project(this.camera);
      this.idles[i]?.pointer(this.mouse.x - head.x, this.mouse.y - head.y, px);
    });
  };

  /** Title screen: a click on your chicken makes it cluck and flap. Returns whether it was hit. */
  pokeMenuChicken(clientX: number, clientY: number): boolean {
    if (!this.showcase || this.session) return false;
    const ndc = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    if (this.raycaster.intersectObject(this.showcase.root, true).length === 0) return false;
    this.idles[0]!.react();
    // Your own cluck recording; the built-in cluck if it can't load.
    void this.audio.playFile(MENU_CLUCK_FILE, 0.9).then((played) => {
      if (!played) this.audio.play('cluck', undefined, 0.9);
    });
    return true;
  }

  /** The chicken and equipped weapon shown on the title screen. */
  setMenuChicken(appearance: Appearance | null, weapon: WeaponId = 'rifle'): void {
    this.showcaseAppearance = appearance;
    this.showcaseWeapon = weapon;
    if (this.showcase) {
      if (appearance) this.showcase.setAppearance(appearance);
      this.showcase.setWeapon(weapon);
    }
  }

  private endShowcase(): void {
    if (!this.showcase) return;
    this.showcase.dispose();
    this.showcase = null;
    for (const c of this.party) c.dispose();
    this.party = [];
    this.idles = [];
  }

  private updateShowcase(dt: number, appearance: Appearance): void {
    if (!this.showcase) {
      this.useMap(SHOWCASE_MAP);
      this.showcase = new Chicken(appearance);
      this.showcase.setWeapon(this.showcaseWeapon);
      this.scene.add(this.showcase.root);
      this.idles = [new ChickenIdle(this.showcase)];
      this.setMenuParty(this.partyLooks);
    }
    const still = this.calm.matches;
    const stage = this.world.stage!;
    stage.still = still;
    const tall = this.camera.aspect < 1;
    const fov = tall ? 50 : 40;
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    // The camera breathes a few millimetres and leans a little with the mouse, never enough to
    // notice by itself: it's what makes the wall and the chicken two separate things.
    const t = (this.menuClock += dt);
    const l = this.lean;
    const follow = this.mouse.inside && !this.mouse.dragging && !still;
    const step = Math.min(dt, 1 / 30);
    l.vx += ((follow ? this.mouse.x * 0.09 : 0) - l.x) * 16 * step - l.vx * 8 * step;
    l.vy += ((follow ? this.mouse.y * 0.04 : 0) - l.y) * 16 * step - l.vy * 8 * step;
    l.x += l.vx * step;
    l.y += l.vy * step;
    const drift = still ? 0 : 1;
    const shot = tall ? MENU_SHOT_TALL : MENU_SHOT;
    const dist = shot.dist + (this.party.length > 0 ? 1 : 0);
    const side = -shot.side * Math.tan((fov * Math.PI) / 360) * this.camera.aspect * dist;
    this.camera.position.set(
      side + l.x + drift * (0.008 * Math.sin(0.37 * t) + 0.004 * Math.sin(0.83 * t + 1.3)),
      shot.height + l.y + drift * (0.005 * Math.sin(0.29 * t + 2) + 0.003 * Math.sin(0.71 * t)),
      dist,
    );
    this.camera.lookAt(side, shot.look, 0);
    [this.showcase, ...this.party].forEach((c, i) => {
      const slot = i > 0 ? PARTY_SLOTS[i - 1]! : { x: 0, z: 0, yaw: STANCE };
      c.root.position.set(slot.x, 0, slot.z);
      c.animate(dt, 0, true);
      this.idles[i]!.update(dt, slot.yaw, { camera: Math.atan2(side - slot.x, dist - slot.z), ready: this.menuReady, wind: stage.wind, still });
    });
  }

  /** Developer World tab: surface colours, sky, fog and light. Kept across map changes. */
  setLook(user: WorldLook): void {
    this.userLook = { ...user };
    this.applyLook();
  }

  private applyLook(): void {
    // An untouched World tab means "the map's own look". The menus always use their own warm
    // look: World tab colours (saved in this browser) are for matches only.
    const own = !this.session ? this.baseLook : JSON.stringify(this.userLook) === DEFAULT_LOOK_KEY ? this.baseLook : this.userLook;
    const tinted = this.bloodMoon > 0 ? bloodMoonLook(own, this.bloodMoon) : own;
    const look = this.zoneLook ? { ...tinted, ...this.zoneLook } : tinted;
    const lookKey = JSON.stringify(look);
    if (lookKey === this.lookKey) return;
    this.lookKey = lookKey;
    this.world.setLook(look);
    this.sky.setColors(look.zenith, look.horizon, look.bounce ?? '#7d735c');
    this.sky.setClouds(look.clouds);
    this.renderer.toneMappingExposure = look.exposure;
    this.scene.environmentIntensity = 0.9 * look.ambient;
    this.overlay.environmentIntensity = this.scene.environmentIntensity;
    // The sky also lights the scene; re-bake that lighting once the colours settle.
    const key = `${look.zenith}|${look.horizon}|${look.clouds}|${look.bounce}|${this.world.map.sun}`;
    if (key !== this.skyKey) {
      this.skyKey = key;
      window.clearTimeout(this.rebakeTimer);
      this.rebakeTimer = window.setTimeout(() => this.rebakeEnvironment(), 250);
    }
  }

  private rebakeEnvironment(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const target = pmrem.fromScene(this.envScene, 0.02);
    pmrem.dispose();
    const wasOn = this.scene.environment === this.environment;
    this.environmentTarget.dispose();
    this.environmentTarget = target;
    this.environment = target.texture;
    if (wasOn) this.scene.environment = this.overlay.environment = this.environment;
  }

  private applyQuality(preset: QualityPreset): void {
    const shadowsChanged = this.renderer.shadowMap.enabled !== preset.shadowMap > 0;
    this.quality = preset;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, preset.pixelRatio, this.world.map.mesh ? 1 : 2));
    this.renderer.shadowMap.enabled = preset.shadowMap > 0;
    Chicken.blobShadows = preset.shadowMap === 0;
    Effects.flashLights = preset.flashLights;
    this.scene.environment = this.overlay.environment = preset.envLight ? this.environment : null;
    this.applyWorldQuality();
    // Materials compiled with (or without) shadow code need rebuilding.
    if (shadowsChanged) {
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (Array.isArray(m)) for (const x of m) x.needsUpdate = true;
        else if (m) m.needsUpdate = true;
      });
    }
    const bloom = preset.bloom && !this.world.map.mesh && !this.world.stage;
    if (bloom && !this.composer) this.composer = this.createComposer();
    if (!bloom && this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    this.resize();
  }

  private applyWorldQuality(): void {
    this.world.setShadows({ mapSize: this.quality.shadowMap, extent: this.world.stage ? STAGE_SHADOW : this.quality.shadowExtent });
    // The night map is big and foggy: a third of the grass looks the same and draws much faster.
    this.world.setDetail(this.quality.foliage * (this.world.map.id === 'night' ? 0.35 : 1));
    this.world.setAmbient(this.quality.envLight);
  }

  /** Renders through a bloom pass, so muzzle flashes, explosions and the sun glow. */
  private createComposer(): EffectComposer {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    const composer = new EffectComposer(this.renderer, target);
    composer.addPass(new RenderPass(this.scene, this.camera));
    const overlay = new RenderPass(this.overlay, this.camera);
    overlay.clear = false;
    overlay.clearDepth = true;
    composer.addPass(overlay);
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.5, 0.45, 1.6));
    composer.addPass(new OutputPass());
    return composer;
  }

  private frame = (time: number): void => {
    // Nothing to draw: a hidden tab, a menu under a dialog, or no account yet.
    if (document.hidden || (!this.session && (this.menuCovered() || !(this.preview || this.showcaseAppearance)))) { this.lastFrameTime = null; this.fpsFrames = this.fpsWindowStart = 0; return; }
    // The menus don't need more than this; a match keeps the display's refresh rate.
    if (!this.session && this.lastFrameTime !== null && time - this.lastFrameTime < 1000 / MENU_FPS - 0.5) return;
    const dt = this.lastFrameTime === null ? 0 : Math.min((time - this.lastFrameTime) / 1000, MAX_FRAME_DT);
    this.lastFrameTime = time;
    this.renderer.info.reset();
    const frameStart = performance.now();

    if (this.session) this.session.update(dt, this.fps);
    else if (this.preview) this.updatePreview(dt);
    else this.updateShowcase(dt, this.showcaseAppearance!);
    const updateMs = performance.now() - frameStart;

    this.sky.update(this.camera, dt);
    this.world.update(dt, this.camera.position);
    this.world.updateShadows(this.session ? this.focusAhead() : STAGE_FOCUS);
    if (this.composer && !nativeOn(this.session?.hvhVisuals??null,'Visuals.Effects.disablePostProcessing')) this.composer.render(dt);
    else {
      this.renderer.render(this.scene, this.camera);
      this.renderOverlay();
    }
    this.renderer.domElement.dataset.updateMs = updateMs.toFixed(1);
    this.renderer.domElement.dataset.frameMs = (performance.now() - frameStart).toFixed(1);
    this.countFrame(time);
  };

  /** The first-person gun on top of the world, lit like the world. */
  private readonly overlayHemi = new THREE.HemisphereLight(0xcfe8ff, 0x4f6b32, 0.9);
  private readonly overlaySun = new THREE.DirectionalLight(0xfff0d8, 2.2);

  private setupOverlay(): void {
    this.overlay.add(this.overlayHemi);
    const sun = this.overlaySun;
    this.overlay.add(sun, sun.target);
    this.overlay.environment = this.environment;
    this.overlay.environmentIntensity = this.scene.environmentIntensity;
  }

  private renderOverlay(): void {
    if (!this.overlay.children.some((o) => o.visible && !(o as THREE.Light).isLight)) return;
    this.renderer.autoClear = false;
    this.renderer.clearDepth();
    this.renderer.render(this.overlay, this.camera);
    this.renderer.autoClear = true;
  }

  /** A point on the ground a little ahead of the camera: where sharp shadows matter most. */
  private focusAhead(): THREE.Vector3 {
    this.camera.getWorldDirection(this.forward);
    this.forward.y = 0;
    if (this.forward.lengthSq() < 1e-6) this.forward.set(0, 0, -1);
    this.forward.normalize();
    return this.shadowFocus.copy(this.camera.position).addScaledVector(this.forward, this.quality.shadowExtent * 0.45).setY(0);
  }

  private updatePreview(dt: number): void {
    const chicken = this.preview!;
    // It turns slowly so you see all of it, and keeps an eye on you while it does.
    this.previewYaw += dt * 0.4;
    chicken.animate(dt, 0, true);
    const stage = this.world.stage!;
    stage.still = this.calm.matches;
    this.previewIdle!.update(dt, this.previewYaw, { camera: 0, ready: false, wind: stage.wind, still: stage.still });
    this.syncFov();
    // Frame the chicken on the right side of wide screens, leaving room for the shop panel.
    const dist = 3.6;
    const aspect = this.camera.aspect;
    const halfFov = Math.atan(Math.tan(((this.camera.fov / 2) * Math.PI) / 180) * aspect);
    const shift = aspect > 1.1 ? dist * Math.tan(halfFov) * 0.42 : 0;
    this.camera.position.set(-shift, 1.2, dist);
    this.camera.lookAt(-shift, 0.85, 0);
  }

  /** Outside a match nothing zooms, so the camera just follows the FOV setting. */
  private syncFov(): void {
    const fov = baseFov();
    if (this.camera.fov === fov) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  private countFrame(time: number): void {
    this.fpsFrames++;
    if (time - this.fpsWindowStart >= 1000) {
      this.fps = Math.round((this.fpsFrames * 1000) / (time - this.fpsWindowStart));
      this.renderer.domElement.dataset.drawCalls = String(this.renderer.info.render.calls);
      this.renderer.domElement.dataset.triangles = String(this.renderer.info.render.triangles);
      this.fpsFrames = 0;
      this.fpsWindowStart = time;
    }
  }

  private resize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setSize(width, height);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(width, height);
    }
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };
}
