import { MAPS, MODES, MODE_IDS, isMapId, rankProgress, type FriendEntry, type MapId, type ModeDef, type ModeId, type Profile } from '@game/shared';
import { clear, formatTime, h, storage } from './dom';
import { anyModalOpen, openModal } from './Modal';

export interface MenuActions {
  /** `map` undefined: any map. `noBots`: the "real players" choice (wait for people). */
  quickPlay(mode: ModeId, map?: MapId, noBots?: boolean): void;
  /** Stops a search started with Play (or a room being joined). */
  cancelSearch(): void;
  browse(): void;
  createRoom(): void;
  joinCode(): void;
  customize(section: 'inventory' | 'loadout' | 'store'): void;
  /** The full friends and party dialog (adding, accepting, leaving). */
  friends(): void;
  /** Invites a friend to your party (the server checks). */
  invite(friend: FriendEntry): void;
  /** Opens on that mode's tab, or overall. */
  leaderboard(mode?: ModeId): void;
  daily(): void;
  account(): void;
  settings(): void;
  privacy(): void;
  /** The how-to-play guide (also F1). */
  guide(): void;
  /** How many people are playing right now. */
  online(): Promise<number>;
  /** Music on or off; returns whether it's now muted. */
  toggleMusic(): boolean;
  musicMuted(): boolean;
  /** Dragging the scene turns your chicken; a click on it makes it react. */
  turnChicken(dx: number): void;
  pokeChicken(x: number, y: number): void;
}

/** The mode list, in groups (a gap between them, no headings). Any mode not listed lands in the last one. */
const GROUPS: ModeId[][] = [
  ['bomb', 'face', 'tdm', 'ctf', 'ffa'],
  ['duel', 'squad', 'hvh', 'arms', 'knife'],
  ['zombie', 'backrooms', 'sandbox', 'training'],
];
for (const id of MODE_IDS) if (!GROUPS.some((g) => g.includes(id))) GROUPS.at(-1)!.push(id);

/** "News" in the menu: newest first. Edit freely. */
const WHATS_NEW: readonly { title: string; text: string }[] = [
  { title: 'A quieter front page', text: 'One sentence and one button: click the underlined words to change them, then Play. Drag your chicken to turn it, click it to say hi.' },
  { title: 'Three new maps', text: 'Cloister for duels and knives, Vineyard for flags and team fights, Quarry for ChikenBomb. Town, Harbor, Frostbite and Factory were rebuilt, and Farm has a barn.' },
  { title: 'Smarter bots', text: 'Bots find their way round walls on every map, go for the flag, and defend it. Quick matches start with full teams.' },
  { title: 'Buy menu', text: 'Five columns, weapon previews and your chicken. Press B in a buy zone during buy time.' },
];

const BOTS_KEY = 'chikengun:menu-no-bots';
const MODE_KEY = 'chikengun:menu-mode';
const mapKey = (mode: ModeId) => `chikengun:map:${mode}`;
/** How often the "playing now" count is refreshed while the title screen is up. */
const ONLINE_EVERY_MS = 20_000;
/** A press that moves less than this is a click (on the chicken), not a drag. */
const CLICK_SLOP_PX = 5;
/** The one-time entrance (style.css `.mm.intro`) is over after this. */
const INTRO_MS = 600;

/** "5 vs 5", "1 vs 1", "Up to 12, everyone for themselves"… */
function playersLine(m: ModeDef): string {
  if (m.training) return 'On your own';
  if (m.building) return `Up to ${m.maxPlayers}, building together`;
  if (m.zombies) return `Up to ${m.maxHumans ?? m.maxPlayers}, together`;
  if (m.teams) return `${m.maxPlayers / 2} vs ${m.maxPlayers / 2}`;
  if (m.maxPlayers === 2) return '1 vs 1';
  return `Up to ${m.maxPlayers}, each for themselves`;
}

type View = 'home' | 'mode' | 'map' | 'rooms';
type Panel = 'menu' | 'friends';
interface Choice { label: string; note?: string; text?: string; current?: boolean; gap?: boolean; pick: () => void }

const textButton = (label: string, run: () => void, cls = '') => h('button', { type: 'button', class: `mm-text ${cls}`.trim(), onclick: run }, label);

/**
 * The title screen: your chicken, and one sentence you can change ("ChikenBomb, on any map, with
 * bots") with a Play button under it. Everything else waits behind three words in the corner.
 */
export class MainMenu {
  readonly root: HTMLElement;
  // The sentence.
  private readonly modeButton = h('button', { type: 'button', class: 'mm-mode mm-pick', 'aria-label': 'Change mode', onclick: () => this.show('mode') });
  private readonly line = h('p', { class: 'mm-line' });
  private readonly playButton = h('button', { type: 'button', class: 'mm-play', onclick: () => this.play() });
  private readonly playLabel = h('span', null, 'Play');
  /** "Rooms", and "Cancel" while searching. */
  private readonly roomsButton = textButton('Rooms', () => (this.searching ? this.actions.cancelSearch() : this.show('rooms')));
  private readonly status = h('p', { class: 'mm-note', role: 'status', 'aria-live': 'polite' });
  private readonly home: HTMLElement;
  // Choosing a mode, a map, or a room.
  private readonly list = h('div', { class: 'mm-choices' });
  private readonly about = h('div', { class: 'mm-about', 'aria-live': 'polite' });
  private readonly chooser: HTMLElement;
  // The corner.
  private readonly friendsButton = textButton('', () => this.togglePanel('friends'), 'mm-wide');
  private readonly friendsBadge = h('span', { class: 'mm-count', hidden: true });
  private readonly menuButton = textButton('Menu', () => this.togglePanel('menu'));
  private readonly name = h('b', { class: 'profile-name' });
  private readonly level = h('span');
  private readonly coins = h('span');
  private readonly musicButton = textButton('Music', () => this.refreshMusic(this.actions.toggleMusic()));
  private readonly accountButton = textButton('Account', () => this.actions.account());
  private readonly menuPanel: HTMLElement;
  private readonly friendsPanel: HTMLElement;
  private readonly friendList = h('div', { class: 'mm-friends' });
  private readonly partyStrip = h('p', { class: 'mm-party' });

  private view: View = 'home';
  private panel: Panel | null = null;
  private onlineTimer = 0;
  private searchTimer = 0;
  private searching = false;
  private busy = false;
  private playing = 0;
  private message = '';
  private messageIsError = false;
  private partyNote = '';
  private shown = false;
  /** The choice in the sentence: with bots (default) or wait for real players. */
  private withoutBots = storage.get(BOTS_KEY) === '1';
  private selected: ModeId = this.savedMode();

  get noBots(): boolean {
    return this.withoutBots;
  }

  constructor(container: HTMLElement, private readonly actions: MenuActions, private readonly canInvite: (f: FriendEntry) => boolean = () => false) {
    this.playButton.append(this.playLabel);
    this.home = h('section', { class: 'mm-home', 'aria-label': 'Play' }, this.modeButton, this.line, h('div', { class: 'mm-go' }, this.playButton, this.roomsButton), this.status);
    this.chooser = h('section', { class: 'mm-chooser', inert: true }, this.list, this.about);

    const item = (label: string, run: () => void, cls = '') => textButton(label, () => { this.togglePanel(null); run(); }, cls);
    this.menuPanel = h(
      'aside',
      { class: 'mm-panel', 'aria-label': 'Menu', inert: true },
      h('p', { class: 'mm-me' }, this.name, this.level, this.coins),
      // Phones have no room for these in the corner.
      h('div', { class: 'mm-narrow' }, item('Inventory', () => actions.customize('inventory')), item('Friends', () => this.togglePanel('friends')), item('Rooms', () => this.show('rooms'))),
      h(
        'div',
        null,
        item('Daily challenges', actions.daily),
        item('Leaderboard', () => actions.leaderboard()),
        item('News', () => this.openNews()),
        item('How to play', actions.guide),
      ),
      h('div', null, item('Settings', actions.settings), this.musicButton, this.accountButton, item('Privacy', actions.privacy)),
    );
    this.friendsPanel = h('aside', { class: 'mm-panel', 'aria-label': 'Friends', inert: true }, this.partyStrip, this.friendList, h('div', null, item('Add friends', actions.friends)));
    this.friendsButton.append('Friends', this.friendsBadge);

    this.root = h(
      'div',
      { class: 'screen mm' },
      this.stage(),
      h('button', { type: 'button', class: 'mm-logo', onclick: () => this.back() }, 'ChikenRunHvh'),
      h('nav', { class: 'mm-corner', 'aria-label': 'Main menu' }, textButton('Inventory', () => actions.customize('inventory'), 'mm-wide'), this.friendsButton, this.menuButton),
      this.home,
      this.chooser,
      this.menuPanel,
      this.friendsPanel,
    );
    container.append(this.root);
    this.refresh();
    this.refreshMusic(actions.musicMuted());
    this.setFriends(0, null, []);

    // Enter plays, the arrows move through an open list, Esc goes back (or stops a search).
    document.addEventListener('keydown', (e) => {
      if (this.root.hidden || anyModalOpen()) return;
      if (e.key === 'Escape' && !e.repeat) {
        if (!this.back() && this.searching) this.actions.cancelSearch();
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && (this.view !== 'home' || this.panel)) {
        const open = this.panel === 'menu' ? this.menuPanel : this.panel === 'friends' ? this.friendsPanel : this.list;
        const all = [...open.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter((b) => b.offsetParent);
        const step = e.key === 'ArrowDown' ? 1 : -1;
        all[(all.indexOf(document.activeElement as HTMLButtonElement) + step + all.length) % all.length]?.focus();
        e.preventDefault();
      } else if (e.key === 'Enter' && !e.repeat && !(e.target as Element).closest?.('button, a, input, select, textarea') && this.view === 'home') {
        e.preventDefault();
        this.play();
      }
    });
  }

  /** The scene behind everything: drag to turn the chicken, click it to make it react. */
  private stage(): HTMLElement {
    const stage = h('div', { class: 'mm-stage', 'aria-hidden': 'true' });
    let drag: { id: number; x: number; moved: number } | null = null;
    stage.addEventListener('pointerdown', (e) => {
      if (this.back()) return;
      drag = { id: e.pointerId, x: e.clientX, moved: 0 };
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      drag.x = e.clientX;
      drag.moved += Math.abs(dx);
      if (dx) this.actions.turnChicken(dx);
    });
    const release = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (e.type === 'pointerup' && drag.moved < CLICK_SLOP_PX) this.actions.pokeChicken(e.clientX, e.clientY);
      drag = null;
    };
    stage.addEventListener('pointerup', release);
    stage.addEventListener('pointercancel', release);
    return stage;
  }

  private savedMode(): ModeId {
    const saved = storage.get(MODE_KEY);
    return saved && MODE_IDS.includes(saved as ModeId) ? (saved as ModeId) : 'bomb';
  }

  private savedMap(): MapId | undefined {
    const map = storage.get(mapKey(this.selected));
    return isMapId(map) && MODES[this.selected].maps.includes(map) ? map : undefined;
  }

  private play(): void {
    if (this.busy) return;
    this.actions.quickPlay(this.selected, this.savedMap(), this.withoutBots);
  }

  /** Closes whatever is open; false if nothing was. */
  private back(): boolean {
    if (this.panel) this.togglePanel(null);
    else if (this.view !== 'home') this.show('home');
    else return false;
    return true;
  }

  // ---------------------------------------------------------------------------
  // The sentence
  // ---------------------------------------------------------------------------

  /** "on any map, with bots": the underlined words can be changed, the rest is how the mode works. */
  private refresh(): void {
    const m = MODES[this.selected];
    this.modeButton.textContent = m.name;
    const pick = (label: string, title: string, run: () => void) => h('button', { type: 'button', class: 'mm-pick', 'aria-label': title, title, disabled: this.busy, onclick: run }, label);
    const map = this.savedMap();
    const where = m.huntOnly ? [] : m.maps.length > 1 ? ['on ', pick(map ? MAPS[map].name : 'any map', 'Change map', () => this.show('map')), ', '] : [`on ${MAPS[m.maps[0]!].name}, `];
    const who = m.training
      ? ['on your own']
      : m.zombies
        ? [`up to ${m.maxHumans} together`]
        : m.ranked || m.noBots
          ? ['with real players']
          : ['with ', pick(this.withoutBots ? 'real players' : 'bots', this.withoutBots ? 'Play with bots' : 'Play with real players only', () => this.setBots(!this.withoutBots))];
    clear(this.line);
    this.line.append(...where, ...who);
    this.refreshNote();
  }

  /** One line under Play, only when there is something to say. */
  private refreshNote(): void {
    const m = MODES[this.selected];
    const waits = !m.training && !m.zombies && (m.ranked || m.noBots || this.withoutBots);
    const note = this.message || this.partyNote || (waits ? `Starts when enough people join.${this.playing > 0 ? ` ${this.playing} playing now.` : ''}` : '');
    if (this.status.textContent !== note) this.status.textContent = note;
    this.status.classList.toggle('error', this.messageIsError);
  }

  private setBots(withoutBots: boolean): void {
    this.withoutBots = withoutBots;
    storage.set(BOTS_KEY, withoutBots ? '1' : '0');
    this.refresh();
    // The line was rebuilt: keep the keyboard where it was.
    (this.line.lastElementChild as HTMLElement | null)?.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------------------
  // Choosing
  // ---------------------------------------------------------------------------

  private show(view: View): void {
    if (this.busy && view !== 'home') return;
    const from = this.view;
    this.view = view;
    if (view !== 'home') {
      this.togglePanel(null);
      this.fill(view);
    }
    this.root.classList.toggle('choosing', view !== 'home');
    this.home.inert = view !== 'home';
    this.chooser.inert = view === 'home';
    if (view === 'home') {
      const back = from === 'mode' ? this.modeButton : from === 'map' ? this.line.querySelector('button') : from === 'rooms' ? this.roomsButton : null;
      if (from !== 'home') back?.focus({ preventScroll: true });
    } else (this.list.querySelector<HTMLElement>('[aria-current]') ?? this.list.querySelector('button'))?.focus({ preventScroll: true });
  }

  private fill(view: Exclude<View, 'home'>): void {
    const m = MODES[this.selected];
    const saved = this.savedMap();
    const map = (id: MapId | undefined): Choice => ({
      label: id ? MAPS[id].name : 'Any map',
      text: id ? MAPS[id].about : 'A different one every match.',
      current: id === saved,
      pick: () => {
        storage.set(mapKey(this.selected), id ?? '');
        this.done();
      },
    });
    const choices: Choice[] =
      view === 'mode'
        ? GROUPS.flatMap((g, i) => g.map((id, j) => ({ label: MODES[id].name, note: playersLine(MODES[id]), text: MODES[id].description, current: id === this.selected, gap: i > 0 && j === 0, pick: () => this.select(id) })))
        : view === 'map'
          ? [map(undefined), ...m.maps.map((id) => map(id))]
          : [
              { label: 'Server browser', text: 'Every open room, with its mode, map and players.', pick: () => this.done(this.actions.browse) },
              { label: 'Create a room', text: 'Your own rules. Keep it private or let anyone in.', pick: () => this.done(this.actions.createRoom) },
              { label: 'Join with a code', text: 'A friend sent you a room code.', pick: () => this.done(this.actions.joinCode) },
            ];
    clear(this.list);
    clear(this.about);
    for (const c of choices) {
      const b = h('button', { type: 'button', class: `mm-choice${c.gap ? ' gap' : ''}`, 'aria-current': c.current ? 'true' : undefined, onclick: c.pick }, h('span', null, c.label), c.note ? h('small', null, c.note) : null);
      const describe = () => {
        this.about.replaceChildren(...(c.note ? [h('b', null, c.note)] : []), h('p', null, c.text ?? ''));
        // Beside its name; near the bottom it grows upwards instead of off the screen.
        this.about.style.top = `${Math.min(b.offsetTop, this.list.offsetHeight - this.about.offsetHeight)}px`;
        for (const o of this.list.children) o.classList.toggle('on', o === b);
      };
      b.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && describe());
      b.addEventListener('focus', describe);
      this.list.append(b);
    }
  }

  private done(then?: () => void): void {
    this.refresh();
    this.show('home');
    then?.();
  }

  /** Picks the mode Play starts (remembered). */
  private select(mode: ModeId): void {
    this.selected = mode;
    storage.set(MODE_KEY, mode);
    this.message = '';
    this.done();
  }

  // ---------------------------------------------------------------------------
  // The corner
  // ---------------------------------------------------------------------------

  private togglePanel(panel: Panel | null): void {
    const next = panel === this.panel ? null : panel;
    if (next && this.view !== 'home') this.show('home');
    this.panel = next;
    this.menuPanel.inert = next !== 'menu';
    this.friendsPanel.inert = next !== 'friends';
    this.root.classList.toggle('paneled', next !== null);
    this.menuButton.setAttribute('aria-expanded', String(next === 'menu'));
    this.friendsButton.setAttribute('aria-expanded', String(next === 'friends'));
    // On a phone the panel covers the whole screen.
    this.menuButton.textContent = next && window.innerWidth < window.innerHeight ? 'Close' : 'Menu';
  }

  private openNews(): void {
    openModal('News', h('div', { class: 'mm-news' }, ...WHATS_NEW.map((n) => h('article', null, h('h3', null, n.title), h('p', null, n.text)))));
  }

  private refreshMusic(muted: boolean): void {
    this.musicButton.textContent = muted ? 'Music off' : 'Music on';
    this.musicButton.setAttribute('aria-pressed', String(!muted));
  }

  /**
   * Friends and party: a number in the corner when someone is online or waiting, each friend with
   * their status and Invite, who's in your party, and what Play does (the leader brings everyone).
   */
  setFriends(waiting: number, party: { names: string[]; leader: string; isLeader: boolean } | null, friends: readonly FriendEntry[] = []): void {
    const count = waiting || friends.filter((f) => f.online).length;
    this.friendsBadge.hidden = count === 0;
    this.friendsBadge.textContent = String(count);
    this.friendsBadge.classList.toggle('new', waiting > 0);
    this.friendsBadge.title = waiting > 0 ? `${waiting} waiting for an answer` : `${count} online`;
    clear(this.friendList);
    if (waiting > 0) this.friendList.append(textButton(waiting === 1 ? '1 request to answer' : `${waiting} requests to answer`, () => this.actions.friends()));
    for (const f of [...friends].sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))) {
      const status = f.inParty ? 'In your party' : f.online ? (f.mode ? `Playing ${MODES[f.mode].name}` : 'Online') : 'Offline';
      const row = h('div', { class: `mm-friend${f.online ? ' online' : ''}` });
      if (this.canInvite(f)) row.append(h('button', { type: 'button', class: 'mm-text mm-pick', 'aria-label': `Invite ${f.name} to your party`, onclick: () => this.actions.invite(f) }, 'Invite'));
      row.append(h('span', null, h('b', null, f.name), h('small', null, status)));
      this.friendList.append(row);
    }
    if (friends.length === 0 && waiting === 0) this.friendList.append(h('p', null, 'No friends yet.'));
    this.partyStrip.hidden = !party;
    this.partyStrip.textContent = party ? `Your party: ${party.names.join(', ')}` : '';
    this.partyNote = !party ? '' : party.isLeader ? (party.names.length > 1 ? 'Your party plays with you.' : '') : `${party.leader} picks the mode.`;
    this.refreshNote();
  }

  // ---------------------------------------------------------------------------
  // Called by the app
  // ---------------------------------------------------------------------------

  /** While a match is being found: "Searching 0:12" on Play, and Rooms becomes Cancel. */
  setSearching(on: boolean): void {
    this.searching = on;
    window.clearInterval(this.searchTimer);
    this.playButton.classList.toggle('searching', on);
    this.roomsButton.textContent = on ? 'Cancel' : 'Rooms';
    this.playLabel.textContent = 'Play';
    if (!on) return;
    const start = Date.now();
    const tick = () => {
      const ms = Date.now() - start;
      this.playLabel.textContent = `Searching ${formatTime(ms - (ms % 1000))}`;
    };
    tick();
    this.searchTimer = window.setInterval(tick, 1000);
  }

  setProfile(p: Profile): void {
    const { rank, next } = rankProgress(p.xp);
    this.name.textContent = p.name;
    this.name.classList.toggle('rainbow', p.developer);
    this.level.textContent = `Level ${rank.level}, ${rank.name}${next ? `. ${(next.xp - p.xp).toLocaleString()} points to go` : ''}`;
    this.level.title = 'Levels move in FaceChiken.';
    this.coins.textContent = `${p.coins.toLocaleString()} coins`;
    this.accountButton.textContent = p.username ? 'Account' : 'Save progress';
  }

  setStatus(text: string, error = false): void {
    this.message = text;
    this.messageIsError = error;
    this.refreshNote();
  }

  /** Only Cancel works while a match is being found. */
  setBusy(busy: boolean): void {
    this.busy = busy;
    if (busy) this.back();
    for (const b of this.root.querySelectorAll('button')) if (b !== this.roomsButton && b !== this.playButton) b.disabled = busy;
    this.playButton.setAttribute('aria-disabled', String(busy));
  }

  setVisible(visible: boolean): void {
    this.root.hidden = !visible;
    window.clearInterval(this.onlineTimer);
    this.togglePanel(null);
    this.show('home');
    if (!visible) return;
    if (!this.shown) {
      this.shown = true;
      this.root.classList.add('intro');
      window.setTimeout(() => this.root.classList.remove('intro'), INTRO_MS);
    }
    this.refresh();
    this.refreshOnline();
    this.onlineTimer = window.setInterval(() => this.refreshOnline(), ONLINE_EVERY_MS);
  }

  /** People in matches right now (you on this screen aren't counted). */
  private refreshOnline(): void {
    void this.actions.online().catch(() => 0).then((n) => {
      this.playing = n;
      this.refreshNote();
    });
  }
}
