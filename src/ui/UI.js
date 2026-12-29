import {
  CARS,
  CAR_LIST,
  BMW_M4,
  CAMERA_LABELS,
  PAINTS,
  CORE_BRANDS,
  FASTEST_CAR_ID,
  getCar,
  getPaint,
} from '../vehicles/CarCatalog.js';
import {
  UPGRADE_DEFS,
  computePerformance,
  upgradeCost,
  upgradeLevelsTotal,
} from '../vehicles/Performance.js';
import { MAP_BUILDINGS, ZONES } from '../world/StartPark.js';
import { clamp } from '../utils/noise.js';

const SPEEDO_MAX = 360;

const SVG_NS = 'http://www.w3.org/2000/svg';
const moneyFormat = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

const UPGRADE_ICONS = {
  turbo: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 0 1 11-7.2"/><path d="M20 12a8 8 0 0 1-11 7.2"/><path d="M15 3v4h-4"/><path d="M9 21v-4h4"/><circle cx="12" cy="12" r="2.3"/></svg>',
  twin: '<svg viewBox="0 0 24 24"><circle cx="7" cy="12" r="4"/><circle cx="17" cy="12" r="4"/><path d="M11 12h2"/><path d="M4 12H2M20 12h2"/></svg>',
  supercharger: '<svg viewBox="0 0 24 24"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/><circle cx="12" cy="12" r="4.2"/></svg>',
  nitrous: '<svg viewBox="0 0 24 24"><path d="M13 2 5 13h6l-1 9 8-12h-6l1-8Z"/></svg>',
  street: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="3.4"/><path d="M12 3.8v3M12 17.2v3M3.8 12h3M17.2 12h3"/></svg>',
  slick: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="4"/><path d="M5 5l3 3M19 5l-3 3M5 19l3-3M19 19l-3-3"/></svg>',
  bigger: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><path d="m5 5 2.2 2.2M19 5l-2.2 2.2M5 19l2.2-2.2M19 19l-2.2-2.2"/></svg>',
  suspension: '<svg viewBox="0 0 24 24"><path d="M7 3v3M17 3v3M7 18v3M17 18v3"/><path d="M7 6h10M7 18h10"/><path d="m7 8 10 2-10 2 10 2-10 2 10 2"/></svg>',
  brakes: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7.4"/><circle cx="12" cy="12" r="2.6"/><path d="M12 4.6v3M17.6 7.6l-2.1 2.1M7 8.5V4h4v3H8.4M7 15.5V20h4v-3H8.4"/></svg>',
};

function formatMoney(value) {
  return moneyFormat.format(value);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function formatRaceTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const mins = Math.floor(seconds / 60);
  const secs = seconds - mins * 60;
  return `${mins}:${secs.toFixed(2).padStart(5, '0')}`;
}

function formatRunTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.0';
  const mins = Math.floor(seconds / 60);
  const secs = seconds - mins * 60;
  return `${mins}:${secs.toFixed(1).padStart(4, '0')}`;
}

function formatPauseStamp(iso) {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return '';
  return date.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function manualKindLabel(kind) {
  if (kind === 'race') return 'RACE';
  if (kind === 'speed') return 'SPEED RUN';
  if (kind === 'park') return 'START PARK';
  return null;
}

function pauseSaveLabel({ manualSavedAt = null, manualKind = null, message = null, error = false } = {}) {
  const stamp = manualSavedAt ? formatPauseStamp(manualSavedAt) : '';
  const kindLabel = manualKindLabel(manualKind);
  const meta = [kindLabel, stamp].filter(Boolean).join(' · ');
  if (message) {
    if (error) return message;
    return meta ? `${message} · ${meta}` : message;
  }
  return meta ? `MANUAL SAVE · ${meta}` : 'NO MANUAL SAVE YET';
}

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

/**
 * All DOM lives here. Game owns state; UI renders it, exposes the modal stack
 * (single top modal) and forwards user actions to game.handleUIAction().
 */
export class UI {
  constructor() {
    this.app = document.getElementById('app');
    this.canvas = document.getElementById('game-canvas');
    this.loadingScreen = document.getElementById('loading-screen');
    this.loadingBar = document.getElementById('loading-bar');
    this.loadingPercent = document.getElementById('loading-percent');
    this.loadingStatus = document.getElementById('loading-status');
    this.titleScreen = document.getElementById('title-screen');
    this.titleSaveLine = document.getElementById('title-save-line');
    this.titleSaveText = document.getElementById('title-save-text');
    this.btnStart = document.getElementById('btn-start');
    this.btnStartLabel = this.btnStart.querySelector('.btn-label');
    this.btnTitleGarage = document.getElementById('btn-title-garage');
    this.hud = document.getElementById('hud');
    this.hudMoney = document.getElementById('hud-money');
    this.hudLocation = document.getElementById('hud-location');
    this.hudPrompt = document.getElementById('hud-prompt');
    this.hudPromptKicker = document.getElementById('hud-prompt-kicker');
    this.hudPromptLabel = document.getElementById('hud-prompt-label');
    this.hudToast = document.getElementById('hud-toast');
    this.objectiveList = document.getElementById('objective-list');
    this.objectiveCount = document.getElementById('objective-count');
    this.speedValue = document.getElementById('speed-value');
    this.gearValue = document.getElementById('gear-value');
    this.rpmValue = document.getElementById('rpm-value');
    this.rpmFill = document.getElementById('rpm-fill');
    this.speedProgress = document.getElementById('speedo-progress');
    this.speedNeedle = document.getElementById('speedo-needle');
    this.nitroFill = document.getElementById('nitro-fill');
    this.nitroBox = document.getElementById('speedo-nitro');
    this.nitroKey = document.getElementById('nitro-key');
    this.minimap = document.getElementById('minimap');
    this.minimapCtx = this.minimap.getContext('2d');
    this.minimapTitle = document.getElementById('minimap-title');
    this.minimapModeLabel = document.getElementById('minimap-mode');
    this.minimapPanel = this.minimap.closest('.minimap-panel');

    // Race HUD.
    this.raceHud = document.getElementById('race-hud');
    this.raceHudTitle = document.getElementById('race-hud-title');
    this.raceHudStatus = document.getElementById('race-hud-status');
    this.raceFields = {
      aLabel: document.getElementById('race-a-label'),
      aValue: document.getElementById('race-a-value'),
      bLabel: document.getElementById('race-b-label'),
      bValue: document.getElementById('race-b-value'),
      cLabel: document.getElementById('race-c-label'),
      cValue: document.getElementById('race-c-value'),
      dLabel: document.getElementById('race-d-label'),
      dValue: document.getElementById('race-d-value'),
    };
    this.countdownEl = document.getElementById('race-countdown');
    this.crashOverlay = document.getElementById('crash-overlay');
    this.crashOverlaySpeed = document.getElementById('crash-overlay-speed');

    this.modalLayer = document.getElementById('modal-layer');
    this.modalPanel = this.modalLayer.querySelector('.modal-panel');
    this.modalScroll = this.modalLayer.querySelector('.modal-scroll');
    this.modalClose = document.getElementById('modal-close');
    this.modalKicker = document.getElementById('modal-kicker');
    this.modalTitle = document.getElementById('modal-title');
    this.modalLede = document.getElementById('modal-lede');
    this.modalContent = document.getElementById('modal-content');
    this.modalFoot = document.getElementById('modal-foot');
    this.fatalScreen = document.getElementById('fatal-screen');
    this.fatalMessage = document.getElementById('fatal-message');

    this.game = null;
    this.modalKind = null;
    this.modalOpen = false;
    this.previousFocus = null;
    this.toastTimer = 0;
    this.visited = new Set();
    this.currentPaint = BMW_M4.paintDefault;
    this.currentCarId = BMW_M4.id;
    this.cache = {};
    this.vehicle = null;
    this._telemetryHandler = null;
    this.raceMiniMode = 'park';
    this.raceMap = null;
    this.raceDots = null;

    this.dealerSave = null;
    this.dealerState = { brand: 'all', sort: 'price-asc', search: '', selectedId: null };
    this.labSave = null;
    this.labCarId = null;

    this.buildSpeedo();
    this.buildMinimapBackground();
    this.bindEvents();
  }

  attach(game) {
    this.game = game;
  }

  // ── Startup / state ─────────────────────────────────────────────────────────

  setLoading(progress, text) {
    const pct = Math.round(clamp(progress, 0, 1) * 100);
    this.loadingBar.style.width = `${pct}%`;
    this.loadingPercent.textContent = String(pct).padStart(2, '0');
    if (text) this.loadingStatus.textContent = text;
  }

  setState(state) {
    this.app.dataset.state = state;
    const showTitle = state === 'title';
    const showHud = state === 'entering' || state === 'playing';

    // The boot screen is removed outright once its work is done. Leaving a
    // fading opaque layer above the live title screen caused its huge logo to
    // ghost through the hero shot on slower GPUs.
    const loadingActive = state === 'loading';
    this.loadingScreen.classList.toggle('is-hidden', !loadingActive);
    this.loadingScreen.setAttribute('aria-hidden', String(!loadingActive));
    this.loadingScreen.style.display = loadingActive ? '' : 'none';
    if (state !== 'modal') {
      this.titleScreen.classList.toggle('is-hidden', !showTitle);
      this.titleScreen.setAttribute('aria-hidden', String(!showTitle));
      this.hud.classList.toggle('is-hidden', !showHud);
      this.hud.setAttribute('aria-hidden', String(!showHud));
      if (!showHud) this.setPrompt(null);
    }
  }

  setTitleSaveInfo(save) {
    // Accept either the SaveManager or its plain data object.
    const hasSave = Boolean(save.hasSave || save.savedAt);
    const count = save.visited.length;
    this.titleSaveLine.classList.toggle('has-save', hasSave);
    const owned = Array.isArray(save.ownedCars) ? save.ownedCars.length : 1;
    this.titleSaveText.textContent = hasSave
      ? `SAVE FOUND · ${formatMoney(save.money)} · ${owned} CARS · ${count} / ${ZONES.length} LANDMARKS`
      : 'NEW SAVE · STARTING FRESH';
    this.btnStartLabel.textContent = hasSave ? 'Continue in Start Park' : 'Enter Start Park';
  }

  /**
   * Reflect the active car in the title hero, HUD and garage affordances.
   */
  setActiveCar(carId, performance = null) {
    const car = getCar(carId);
    const perf = performance || computePerformance(car, {});
    const specs = perf.stats;
    this.currentCarId = car.id;

    const desc = document.getElementById('title-desc');
    if (desc) {
      desc.textContent = `${car.fullName} is waiting in Start Park. Race, earn and tune your way up a ${CAR_LIST.length}-car ladder to the 300 mph club.`;
    }
    const garageBtn = document.getElementById('btn-title-garage');
    if (garageBtn) garageBtn.textContent = `${car.model} Garage`;
    const hudCar = document.getElementById('hud-car-name');
    if (hudCar) hudCar.textContent = car.fullName;

    const hero = document.getElementById('hero-specs');
    if (hero) {
      const brandMark =
        car.brand === 'BMW'
          ? '<span class="m-stripe"><i></i><i></i><i></i></span>'
          : '<span class="brand-bullet"></span>';
      const engineLabel = escapeHtml(specs.engine);
      hero.innerHTML = `
        <div class="hero-spec"><span>ENGINE</span><strong class="hero-engine">${engineLabel}</strong></div>
        <div class="hero-spec"><span>OUTPUT</span><strong>${specs.powerHp} <i>HP</i></strong></div>
        <div class="hero-spec"><span>0–60</span><strong>${specs.zeroToSixty} <i>SEC</i></strong></div>
        <div class="hero-spec"><span>TOP SPEED</span><strong>${specs.topSpeedMph} <i>MPH</i></strong></div>
        <div class="hero-tag">${brandMark}<div><span>YOUR CURRENT CAR</span><strong>${escapeHtml(car.fullName.toUpperCase())}</strong></div></div>`;
    }
  }

  setMoney(amount) {
    this.hudMoney.textContent = formatMoney(amount);
  }

  setObjectives(visitedIds) {
    this.visited = new Set(visitedIds);
    let count = 0;
    for (const item of this.objectiveList.querySelectorAll('li')) {
      const visited = this.visited.has(item.dataset.zone);
      item.classList.toggle('is-visited', visited);
      if (visited) count += 1;
    }
    this.objectiveCount.textContent = `${count} / ${ZONES.length}`;
  }

  setPrompt(zone) {
    if (!zone) {
      if (!this.hudPrompt.hidden) this.hudPrompt.hidden = true;
      this.cache.promptId = null;
      return;
    }
    if (this.cache.promptId === zone.id) return;
    this.cache.promptId = zone.id;
    const visited = this.visited.has(zone.id);
    this.hudPromptKicker.textContent = visited ? 'REVISIT · INTERACT' : zone.kicker || 'INTERACT';
    this.hudPromptLabel.textContent = zone.name;
    this.hudPrompt.hidden = false;
  }

  showToast(message, options = {}) {
    const { amber = false, duration = 2400 } = options;
    window.clearTimeout(this.toastTimer);
    this.hudToast.textContent = message;
    this.hudToast.classList.toggle('is-amber', amber);
    this.hudToast.classList.add('is-visible');
    this.toastTimer = window.setTimeout(() => {
      this.hudToast.classList.remove('is-visible');
    }, duration);
  }

  toggleHud() {
    this.hud.classList.toggle('is-ui-hidden');
    return this.hud.classList.contains('is-ui-hidden');
  }

  showFatal(message) {
    if (message) this.fatalMessage.textContent = message;
    this.fatalScreen.classList.remove('is-hidden');
  }

  // ── Buttons, modal delegation, focus trap ──────────────────────────────────

  bindEvents() {
    this.btnStart.addEventListener('click', () => {
      this.game?.enterStartPark();
    });
    this.btnTitleGarage.addEventListener('click', () => {
      this.game?.openZone('garage');
    });

    this.modalLayer.addEventListener('click', (event) => {
      const closer = event.target.closest('[data-modal-close]');
      if (closer) {
        event.preventDefault();
        this.game?.closeModal();
        return;
      }
      const brandBtn = event.target.closest('[data-dealer-brand]');
      if (brandBtn) {
        event.preventDefault();
        this.setDealerBrand(brandBtn.dataset.dealerBrand);
        return;
      }
      const dealerCard = event.target.closest('[data-dealer-card]');
      if (dealerCard) {
        event.preventDefault();
        this.selectDealerCar(dealerCard.dataset.dealerCard);
        return;
      }
      const actionEl = event.target.closest('[data-action]');
      if (actionEl) {
        event.preventDefault();
        this.game?.handleUIAction(actionEl.dataset.action, actionEl.dataset, actionEl, event);
      }
    });

    this.modalLayer.addEventListener('input', (event) => {
      if (event.target.id === 'dealer-search') {
        this.dealerState.search = event.target.value;
        this.applyDealerFilter();
      }
    });

    this.modalLayer.addEventListener('change', (event) => {
      if (event.target.id === 'dealer-sort') {
        this.dealerState.sort = event.target.value;
        this.applyDealerFilter();
      } else if (event.target.id === 'dealer-brand-mobile') {
        this.setDealerBrand(event.target.value);
      }
    });

    document.addEventListener('keydown', (event) => {
      if (!this.modalOpen || event.key !== 'Tab') return;
      this.trapFocus(event);
    });
  }

  trapFocus(event) {
    const focusables = [
      ...this.modalPanel.querySelectorAll(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ),
    ].filter((el) => el.offsetParent !== null);
    if (!focusables.length) {
      event.preventDefault();
      this.modalPanel.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === this.modalPanel || !this.modalPanel.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  isModalOpen() {
    return this.modalOpen;
  }

  openModal({ kind, kicker, title, lede, content, footer = '', panelClass = '' }) {
    if (!this.modalOpen) this.previousFocus = document.activeElement;
    this.modalKind = kind;
    this.modalOpen = true;
    this.modalKicker.textContent = kicker;
    this.modalTitle.innerHTML = title;
    this.modalLede.textContent = lede;
    this.modalContent.innerHTML = content;
    this.modalFoot.innerHTML = footer;
    this.modalFoot.hidden = !footer;
    this.modalPanel.classList.remove(
      'pause-panel',
      'dealer-panel',
      'lab-panel',
      'result-panel',
      'crash-panel'
    );
    if (panelClass) this.modalPanel.classList.add(panelClass);
    this.modalLayer.classList.remove('is-hidden');
    this.modalLayer.classList.add('is-open');
    this.modalLayer.setAttribute('aria-hidden', 'false');
    this.modalScroll.scrollTop = 0;

    window.requestAnimationFrame(() => {
      const auto = this.modalPanel.querySelector('[data-autofocus]');
      (auto || this.modalPanel).focus({ preventScroll: true });
    });
  }

  closeModal(restoreFocus = true) {
    if (!this.modalOpen) return;
    this.modalOpen = false;
    this.modalKind = null;
    this.modalLayer.classList.remove('is-open');
    this.modalLayer.classList.add('is-hidden');
    this.modalLayer.setAttribute('aria-hidden', 'true');
    this.cache.promptId = null;
    const restore = restoreFocus ? this.previousFocus : null;
    this.previousFocus = null;
    window.setTimeout(() => {
      if (this.modalOpen) return;
      this.modalContent.innerHTML = '';
      this.modalFoot.innerHTML = '';
      if (restore && document.contains(restore) && restore.offsetParent !== null) {
        restore.focus({ preventScroll: true });
      }
    }, 290);
  }

  // ── Modal content builders ──────────────────────────────────────────────────

  openGarage({ paintId, carId = this.currentCarId, context, save = null, performance = null }) {
    const saveData = save || this.game?.save?.get?.() || null;
    const ownedIds = (saveData?.ownedCars || [BMW_M4.id]).filter((id) => Object.prototype.hasOwnProperty.call(CARS, id));
    const paint = getPaint(paintId);
    this.currentPaint = paint.id;
    const car = getCar(carId);
    this.currentCarId = car.id;
    const upgrades = saveData?.upgrades?.[car.id] || {};
    const perf = performance || computePerformance(car, upgrades);
    const specs = perf.stats;
    const upgradeCount = upgradeLevelsTotal(upgrades);

    const swatches = PAINTS.map((item) => {
      const active = item.id === paint.id;
      return `
        <button type="button" class="swatch${active ? ' is-active' : ''}" data-action="paint" data-paint="${item.id}" aria-pressed="${active}" title="${item.name}">
          <span class="swatch-chip" style="background:${item.css}"></span>
          <span class="swatch-name">${item.name}</span>
          <span class="swatch-check" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="m3.2 8.4 3 3 6.6-7"/></svg></span>
        </button>`;
    }).join('');

    const carCards = ownedIds
      .map((id) => {
        const item = getCar(id);
        const active = item.id === car.id;
        const itemPerf = computePerformance(item, saveData?.upgrades?.[item.id] || {});
        const meta = `${item.year} · ${item.badge || item.brand}`;
        return `
          <button type="button" class="car-card${active ? ' is-active' : ''}" data-action="car" data-car="${item.id}" aria-pressed="${active}">
            <span class="car-card-meta">${escapeHtml(meta)}</span>
            <strong>${escapeHtml(item.fullName)}</strong>
            <small>${escapeHtml(item.blurb || item.specs.engine)}</small>
            <span class="car-card-stats"><b>${itemPerf.stats.powerHp} HP</b><i>${itemPerf.stats.weightKg.toLocaleString('en-US')} KG</i><i>${itemPerf.stats.topSpeedMph} MPH</i></span>
            <span class="car-card-cta">${active ? 'CURRENT CAR' : 'SWITCH TO THIS CAR'}</span>
          </button>`;
      })
      .join('');

    const specRows = [
      ['Engine', specs.engine],
      ['Torque', `${specs.torqueNm} Nm${specs.displacementCc ? ` · ${(specs.displacementCc / 1000).toFixed(2)} L` : ''}`],
      ['Gearbox', specs.transmission],
      ['Drivetrain', specs.drivetrain],
      ['Dimensions', `${specs.lengthMm.toLocaleString('en-US')} × ${specs.widthMm.toLocaleString('en-US')} × ${specs.heightMm.toLocaleString('en-US')} mm`],
      ['Wheelbase', `${specs.wheelbaseMm.toLocaleString('en-US')} mm`],
    ];
    if (perf.nitro.installed) {
      specRows.push(['Nitrous top speed', `${specs.topSpeedNitroMph} mph · ${perf.nitro.capacitySeconds.toFixed(1)} s bottle`]);
    }
    if (specs.wheels) specRows.push(['Wheels', specs.wheels]);
    if (specs.brakes) specRows.push(['Brakes', specs.brakes]);
    if (specs.safety) specRows.push(['Safety', specs.safety]);
    if (specs.roof) specRows.push(['Roof', specs.roof]);
    const specList = specRows
      .map(([label, value]) => `<li><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></li>`)
      .join('');

    const callout =
      car.id === 'bmw_m2_racing'
        ? `<strong>Built in Sculta-Pipe · watertight CAD asset</strong><p>4587 × 2068 × 1369 mm, 2857 mm wheelbase. Carbon roof, FIA roll cage, 10×18 forged wheels and Goodyear slicks are all modelled.</p>`
        : upgradeCount > 0
          ? `<strong>Tuned at Apex Performance Lab</strong><p>${upgradeCount} upgrade stage${upgradeCount === 1 ? '' : 's'} installed. Parts are stored per car — switch cars in your garage and each keeps its own build.</p>`
          : `<strong>Factory fresh — ready for the lab</strong><p>Visit the Performance Lab to install turbo, twin-turbo, supercharger, nitrous, tyres, suspension and brakes. Upgrades are saved per car.</p>`;

    const content = `
      <div class="garage-stack">
        <section class="car-picker" aria-label="Choose car">
          <div class="section-label"><b>01</b> / YOUR CARS</div>
          <div class="car-cards" role="group" aria-label="Cars in your garage">${carCards}</div>
          <div class="garage-tools"><span><strong>${ownedIds.length}</strong> of ${CAR_LIST.length} cars owned</span><span>Buy more at the Dealership</span></div>
        </section>
        <div class="garage-grid">
          <section class="garage-paint" aria-label="Paint finish">
            <div class="section-label"><b>02</b> / PAINTWORK</div>
            <h3>Choose your finish</h3>
            <p>Factory-inspired finishes, applied instantly to your ${escapeHtml(car.model)}. Repaints are free while you are in Start Park.</p>
            <div class="swatch-grid" role="group" aria-label="Paint colours">${swatches}</div>
            <div class="paint-readout"><span>Current finish</span><strong id="paint-current-name">${paint.name}</strong></div>
          </section>
          <section class="garage-specs" aria-label="Current car specification">
            <div class="section-label"><b>03</b> / CURRENT BUILD</div>
            <h3>${escapeHtml(car.fullName)}</h3>
            <div class="spec-grid">
              <div class="spec-cell"><span>Output</span><strong>${specs.powerHp} <i>HP</i></strong></div>
              <div class="spec-cell"><span>0–60 mph</span><strong>${specs.zeroToSixty} <i>SEC</i></strong></div>
              <div class="spec-cell"><span>Top speed</span><strong>${specs.topSpeedMph} <i>MPH</i></strong></div>
              <div class="spec-cell"><span>Kerb weight</span><strong>${specs.weightKg.toLocaleString('en-US')} <i>KG</i></strong></div>
            </div>
            <ul class="spec-list">${specList}</ul>
            <div class="callout">
              <span class="callout-dot"></span>
              <div>${callout}</div>
            </div>
          </section>
        </div>
      </div>`;

    const bank = saveData ? formatMoney(saveData.money) : 'your bank';
    const footer = `
      <span class="foot-note"><strong>Car &amp; paint saved</strong> · ${ownedIds.length} of ${CAR_LIST.length} cars owned · ${bank} in the bank</span>
      <button type="button" class="btn btn--ghost btn--small" data-modal-close>${context === 'title' ? 'Back to title' : 'Back to Start Park'}</button>`;

    this.openModal({
      kind: 'garage',
      kicker: 'START PARK · GARAGE',
      title: `${escapeHtml(car.model)} <em>Garage</em>`,
      lede: 'Your garage, your canvas. Switch between the cars you own, repaint them for free, and tune each one at the Performance Lab.',
      content,
      footer,
    });
  }

  updateGaragePaint(paintId) {
    const paint = getPaint(paintId);
    this.currentPaint = paint.id;
    if (this.modalKind !== 'garage') return;
    for (const swatch of this.modalContent.querySelectorAll('.swatch')) {
      const active = swatch.dataset.paint === paint.id;
      swatch.classList.toggle('is-active', active);
      swatch.setAttribute('aria-pressed', String(active));
    }
    const readout = document.getElementById('paint-current-name');
    if (readout) readout.textContent = paint.name;
  }

  // ── Dealership: 186-car catalogue with filters, detail panel and purchases ──

  dealerFallbackSave(save) {
    return (
      save ||
      this.game?.save?.get?.() || {
        money: 0,
        carId: BMW_M4.id,
        ownedCars: [BMW_M4.id],
        upgrades: {},
      }
    );
  }

  dealerFooter() {
    const save = this.dealerSave || this.dealerFallbackSave();
    const owned = save.ownedCars?.length || 0;
    return `
      <span class="foot-note"><strong>${owned} / ${CAR_LIST.length} cars owned</strong> · race winnings spend from your bank instantly</span>
      <button type="button" class="btn btn--ghost btn--small" data-modal-close>Back to Start Park</button>`;
  }

  openDealership(save, options = {}) {
    this.dealerSave = this.dealerFallbackSave(save);
    this.dealerState = this.dealerState || {
      brand: 'all',
      sort: 'price-asc',
      search: '',
      selectedId: null,
    };
    if (options.selectedId) this.dealerState.selectedId = options.selectedId;
    if (!this.dealerState.selectedId) this.dealerState.selectedId = this.dealerSave.carId;

    const chipDefs = [
      ['all', 'All'],
      ...CORE_BRANDS.map((brand) => [brand, brand]),
      ['other', 'Other'],
    ];
    const brandFilters = [
      ['all', 'Every brand'],
      ...CORE_BRANDS.map((brand) => [brand, brand]),
      ['other', 'Other brands'],
    ];
    const sortDefs = [
      ['price-asc', 'Price · low to high'],
      ['price-desc', 'Price · high to low'],
      ['top-desc', 'Top speed · fastest'],
      ['fast-asc', '0–60 · quickest'],
      ['power-desc', 'Power · highest'],
      ['brand-asc', 'Brand · A to Z'],
    ];
    const chips = chipDefs
      .map(
        ([value, label]) =>
          `<button type="button" class="chip${this.dealerState.brand === value ? ' is-active' : ''}" data-dealer-brand="${value}">${escapeHtml(label)}</button>`
      )
      .join('');
    const brandOptions = brandFilters
      .map(
        ([value, label]) =>
          `<option value="${value}"${this.dealerState.brand === value ? ' selected' : ''}>${escapeHtml(label)}</option>`
      )
      .join('');
    const sortOptions = sortDefs
      .map(
        ([value, label]) =>
          `<option value="${value}"${this.dealerState.sort === value ? ' selected' : ''}>${escapeHtml(label)}</option>`
      )
      .join('');

    const content = `
      <div class="dealer-shell">
        <div class="dealer-toolbar">
          <div class="dealer-chips" role="group" aria-label="Filter by brand">${chips}</div>
          <div class="dealer-tools">
            <label class="dealer-search">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>
              <input id="dealer-search" type="search" autocomplete="off" spellcheck="false" placeholder="Search ${CAR_LIST.length} cars" value="${escapeHtml(this.dealerState.search)}" aria-label="Search cars by name or brand">
            </label>
            <select id="dealer-sort" class="dealer-select" aria-label="Sort cars">${sortOptions}</select>
            <select id="dealer-brand-mobile" class="dealer-select" aria-label="Filter by brand (compact)">${brandOptions}</select>
          </div>
        </div>
        <div class="dealer-result-line"><span id="dealer-count-line"><strong>${CAR_LIST.length}</strong> CARS</span><span id="dealer-filter-line">ALL BRANDS · PRICE LOW TO HIGH</span></div>
        <div class="dealer-layout">
          <div class="dealer-list-wrap">
            <div class="dealer-list" id="dealer-list"></div>
          </div>
          <aside class="dealer-detail" id="dealer-detail" aria-live="polite"></aside>
        </div>
      </div>`;

    this.openModal({
      kind: 'dealership',
      kicker: 'START PARK · SHOWROOM',
      title: 'The <em>Dealership</em>',
      lede: `${CAR_LIST.length} cars. ${CORE_BRANDS.length} headline legends and ${new Set(CAR_LIST.map((car) => car.brand)).size} brands in total. Every one can be bought, driven, painted and tuned — the Aventador SVJ sits at the top of the stock-car ladder.`,
      content,
      footer: this.dealerFooter(),
      panelClass: 'dealer-panel',
    });

    // Hide the secondary brand select on desktop (chips do the job); it exists
    // as an accessible fallback for narrow layouts.
    this.renderDealerList(false);
    this.renderDealerDetail();
  }

  dealerFilterCars() {
    const state = this.dealerState;
    const query = (state.search || '').trim().toLowerCase();
    let cars = CAR_LIST.filter((car) => {
      if (state.brand === 'other' && CORE_BRANDS.includes(car.brand)) return false;
      if (state.brand !== 'all' && state.brand !== 'other' && car.brand !== state.brand) return false;
      if (!query) return true;
      const haystack = `${car.brand} ${car.model} ${car.fullName} ${car.year} ${car.tier}`.toLowerCase();
      return query.split(/\s+/).every((part) => haystack.includes(part));
    });
    switch (state.sort) {
      case 'price-desc':
        cars = [...cars].sort((a, b) => b.price - a.price || a.brand.localeCompare(b.brand));
        break;
      case 'top-desc':
        cars = [...cars].sort((a, b) => b.specs.topSpeedMph - a.specs.topSpeedMph || a.price - b.price);
        break;
      case 'fast-asc':
        cars = [...cars].sort((a, b) => a.specs.zeroToSixty - b.specs.zeroToSixty || a.price - b.price);
        break;
      case 'power-desc':
        cars = [...cars].sort((a, b) => b.specs.powerHp - a.specs.powerHp || a.price - b.price);
        break;
      case 'brand-asc':
        cars = [...cars].sort((a, b) => a.brand.localeCompare(b.brand) || a.price - b.price);
        break;
      case 'price-asc':
      default:
        cars = [...cars].sort((a, b) => a.price - b.price || a.brand.localeCompare(b.brand));
        break;
    }
    return cars;
  }

  renderDealerList(keepScroll = false) {
    if (this.modalKind !== 'dealership') return;
    const listEl = document.getElementById('dealer-list');
    if (!listEl) return;
    const scroll = keepScroll ? listEl.scrollTop : 0;
    const save = this.dealerSave || this.dealerFallbackSave();
    const cars = this.dealerFilterCars();
    if (!cars.some((car) => car.id === this.dealerState.selectedId)) {
      this.dealerState.selectedId = cars[0]?.id || null;
    }
    const ownedSet = new Set(save.ownedCars || []);
    const cards = cars
      .map((car) => {
        const owned = ownedSet.has(car.id);
        const selected = car.id === this.dealerState.selectedId;
        let badge;
        if (car.id === FASTEST_CAR_ID) {
          badge = '<span class="dealer-card-badge is-fastest">FASTEST STOCK</span>';
        } else if (owned) {
          badge = '<span class="dealer-card-badge">OWNED</span>';
        } else {
          badge = `<span class="dealer-card-badge is-neutral">${escapeHtml(car.tier)}</span>`;
        }
        return `
          <button type="button" class="dealer-card${selected ? ' is-selected' : ''}${owned ? ' is-owned' : ''}" data-dealer-card="${car.id}" aria-pressed="${selected}">
            <span class="dealer-card-top"><span>${escapeHtml(car.brand)}</span>${badge}</span>
            <span class="dealer-card-name">${escapeHtml(car.model)}</span>
            <span class="dealer-card-bottom">
              <span class="dealer-card-price">${formatMoney(car.price)}</span>
              <span class="dealer-card-stats"><b>${car.specs.powerHp} HP</b><span>${car.specs.topSpeedMph} MPH</span><span>${car.specs.zeroToSixty}s</span></span>
            </span>
          </button>`;
      })
      .join('');

    listEl.innerHTML =
      cards.length > 0
        ? cards
        : '<div class="dealer-detail-empty" style="grid-column:1/-1">No cars match that search. Try a brand name or model.</div>';
    const countEl = document.getElementById('dealer-count-line');
    if (countEl) {
      const label =
        cars.length === CAR_LIST.length
          ? `<strong>${cars.length}</strong> CARS`
          : `<strong>${cars.length}</strong> OF ${CAR_LIST.length} CARS`;
      countEl.innerHTML = label;
    }
    const filterEl = document.getElementById('dealer-filter-line');
    if (filterEl) {
      const brandLabel =
        this.dealerState.brand === 'all'
          ? 'ALL BRANDS'
          : this.dealerState.brand === 'other'
            ? 'OTHER BRANDS'
            : this.dealerState.brand.toUpperCase();
      const sortLabel =
        {
          'price-asc': 'PRICE LOW TO HIGH',
          'price-desc': 'PRICE HIGH TO LOW',
          'top-desc': 'TOP SPEED',
          'fast-asc': 'QUICKEST 0–60',
          'power-desc': 'MOST POWER',
          'brand-asc': 'BRAND A–Z',
        }[this.dealerState.sort] || 'PRICE LOW TO HIGH';
      filterEl.textContent = `${brandLabel} · ${sortLabel}`;
    }
    listEl.scrollTop = scroll;
  }

  renderDealerDetail() {
    if (this.modalKind !== 'dealership') return;
    const detailEl = document.getElementById('dealer-detail');
    if (!detailEl) return;
    const save = this.dealerSave || this.dealerFallbackSave();
    const car = CAR_LIST.find((item) => item.id === this.dealerState.selectedId);
    if (!car) {
      detailEl.innerHTML = '<div class="dealer-detail-empty">Search or pick a car from the list to see its specs, price and purchase options.</div>';
      return;
    }
    const owned = (save.ownedCars || []).includes(car.id);
    const active = save.carId === car.id;
    const money = save.money || 0;
    const perf = computePerformance(car, owned ? save.upgrades?.[car.id] || {} : {});
    const stats = perf.stats;
    const shortfall = Math.max(0, car.price - money);
    const isFastest = car.id === FASTEST_CAR_ID;

    let primaryAction;
    if (owned && active) {
      primaryAction = '<button type="button" class="btn btn--ghost btn--small" disabled>YOUR CURRENT CAR</button>';
    } else if (owned) {
      primaryAction = `<button type="button" class="btn btn--primary btn--small" data-action="select-car" data-car="${car.id}">SELECT &amp; DRIVE</button>`;
    } else if (shortfall === 0) {
      primaryAction = `<button type="button" class="btn btn--primary btn--small" data-action="buy-car" data-car="${car.id}">BUY &amp; DRIVE — ${formatMoney(car.price)}</button>`;
    } else {
      primaryAction = `<button type="button" class="btn btn--ghost btn--small" disabled>NEED ${formatMoney(shortfall)} MORE</button>`;
    }

    const chips = `
      <span class="tier-chip">${escapeHtml(car.tier)}</span>
      ${isFastest ? '<span class="fast-chip">FASTEST STOCK CAR</span>' : ''}
      ${owned ? '<span class="owned-chip">OWNED</span>' : ''}`;

    const fastestCallout = isFastest
      ? `<div class="callout" style="margin-top:12px">
          <span class="callout-dot"></span>
          <div>
            <strong>The fastest stock car in APEX CRASH</strong>
            <p>217 mph and 2.5 s to 60. Fully tuned with nitrous it is the only car that can break 300 mph — and the smash wall.</p>
          </div>
        </div>`
      : '';

    detailEl.innerHTML = `
      <div class="dealer-detail-body">
        <div class="dealer-detail-top">${chips}</div>
        <h3>${escapeHtml(car.brand)} <em>${escapeHtml(car.model)}</em></h3>
        <p class="dealer-detail-blurb">${escapeHtml(car.blurb || '')} ${owned ? 'This car is in your garage.' : 'Buying adds it to your garage and switches you into it immediately.'}</p>
        <div class="dealer-price"><span>${owned ? 'GARAGE VALUE' : 'SHOWROOM PRICE'}</span><strong>${formatMoney(car.price)}</strong></div>
        <div class="dealer-stat-grid">
          <div><span>Power</span><strong>${stats.powerHp} <i>HP</i></strong></div>
          <div><span>Top speed</span><strong>${stats.topSpeedMph} <i>MPH</i></strong></div>
          <div><span>0–60 mph</span><strong>${stats.zeroToSixty} <i>SEC</i></strong></div>
          <div><span>Weight</span><strong>${stats.weightKg.toLocaleString('en-US')} <i>KG</i></strong></div>
        </div>
        <div class="dealer-spec-lines">
          <span><strong>Engine</strong> · ${escapeHtml(stats.engine)}</span>
          <span><strong>Drivetrain</strong> · ${escapeHtml(stats.drivetrain)}</span>
          <span><strong>Gearbox</strong> · ${escapeHtml(stats.transmission)}</span>
          <span><strong>Tune</strong> · ${owned ? `${upgradeLevelsTotal(save.upgrades?.[car.id] || {})} stage${upgradeLevelsTotal(save.upgrades?.[car.id] || {}) === 1 ? '' : 's'} installed${perf.nitro.installed ? ` · nitrous top speed ${stats.topSpeedNitroMph} mph` : ''}` : 'Stock · upgrades available after purchase at the Performance Lab'}</span>
        </div>
        ${fastestCallout}
        <div class="dealer-actions">${primaryAction}</div>
        <p class="dealer-note-line" style="margin-top:10px"><strong>${formatMoney(money)}</strong> in your bank${shortfall > 0 && !owned ? ` · You need ${formatMoney(shortfall)} more. Race at the Alpine Loop or Top Speed Run? The circuit pays.` : ''}</p>
      </div>`;
    detailEl.scrollTop = 0;
  }

  setDealerBrand(value) {
    const allowed = ['all', 'other', ...CORE_BRANDS];
    if (!allowed.includes(value)) return;
    this.dealerState.brand = value;
    for (const chip of this.modalContent.querySelectorAll('[data-dealer-brand]')) {
      chip.classList.toggle('is-active', chip.dataset.dealerBrand === value);
    }
    const mobileSelect = document.getElementById('dealer-brand-mobile');
    if (mobileSelect) mobileSelect.value = value;
    this.applyDealerFilter({ resetScroll: true });
  }

  selectDealerCar(id) {
    if (this.modalKind !== 'dealership') return;
    const car = CAR_LIST.find((item) => item.id === id);
    if (!car) return;
    this.dealerState.selectedId = id;
    for (const card of this.modalContent.querySelectorAll('[data-dealer-card]')) {
      const selected = card.dataset.dealerCard === id;
      card.classList.toggle('is-selected', selected);
      card.setAttribute('aria-pressed', String(selected));
    }
    this.renderDealerDetail();
  }

  applyDealerFilter({ resetScroll = false } = {}) {
    if (this.modalKind !== 'dealership') return;
    const listEl = document.getElementById('dealer-list');
    if (resetScroll && listEl) listEl.scrollTop = 0;
    this.renderDealerList(resetScroll ? false : true);
    this.renderDealerDetail();
  }

  refreshDealership(options = {}) {
    if (this.modalKind !== 'dealership') return;
    this.dealerSave = this.game?.save?.get?.() || this.dealerSave;
    if (options.selectedId) this.dealerState.selectedId = options.selectedId;
    const listEl = document.getElementById('dealer-list');
    const scroll = listEl ? listEl.scrollTop : 0;
    this.renderDealerList(true);
    if (listEl) listEl.scrollTop = scroll;
    this.renderDealerDetail();
    this.modalFoot.innerHTML = this.dealerFooter();
  }

  // ── Performance Lab: per-car, three-stage upgrades ──────────────────────────

  buildLab(save) {
    const car = getCar(save.carId);
    const upgrades = save.upgrades?.[car.id] || {};
    const perf = computePerformance(car, upgrades);
    const stats = perf.stats;
    const money = save.money || 0;

    const cards = UPGRADE_DEFS.map((def) => {
      const level = Math.max(0, Math.min(def.maxLevel, Number(upgrades[def.id]) || 0));
      const maxed = level >= def.maxLevel;
      const nextLevel = Math.min(def.maxLevel, level + 1);
      const price = upgradeCost(car, def.id, nextLevel);
      const canAfford = money >= price;
      const pips = Array.from({ length: def.maxLevel }, (_, index) => `<i class="${index < level ? 'is-on' : ''}"></i>`).join('');
      let button;
      if (maxed) {
        button = '<button type="button" class="btn btn--ghost btn--small upgrade-buy is-max" disabled>FULLY TUNED</button>';
      } else if (!canAfford) {
        button = `<button type="button" class="btn btn--ghost btn--small upgrade-buy" disabled>NEED ${formatMoney(price - money)} MORE</button>`;
      } else {
        button = `<button type="button" class="btn btn--primary btn--small upgrade-buy" data-action="buy-upgrade" data-upgrade="${def.id}">INSTALL — ${formatMoney(price)}</button>`;
      }
      return `
        <article class="upgrade-card upgradable${maxed ? ' is-maxed' : ''}">
          <div class="upgrade-head">
            <span class="upgrade-icon" aria-hidden="true">${UPGRADE_ICONS[def.id] || ''}</span>
            <div>
              <h4>${escapeHtml(def.name)}</h4>
              <div class="upgrade-pips" aria-hidden="true">${pips}</div>
            </div>
          </div>
          <p class="upgrade-desc">${escapeHtml(def.description)}</p>
          <div class="upgrade-effect">${escapeHtml(def.effect)}</div>
          <div class="upgrade-foot">
            <span class="upgrade-level">STAGE <strong>${level}</strong> / ${def.maxLevel}${maxed ? ' · MAXED' : ` · NEXT ${formatMoney(price)}`}</span>
            ${button}
          </div>
        </article>`;
    }).join('');

    const content = `
      <div class="lab-top">
        <div class="lab-car">
          <span>ACTIVE CAR · PARTS ARE STORED PER CAR</span>
          <strong>${escapeHtml(car.fullName)}</strong>
          <small>${stats.powerHp} HP · ${stats.zeroToSixty}s 0–60 · ${stats.topSpeedMph} MPH${perf.nitro.installed ? ` · ${stats.topSpeedNitroMph} MPH ON NITROUS` : ' · NO NITROUS FITTED'}</small>
        </div>
        <div class="lab-bank"><span>BANK</span><strong>${formatMoney(money)}</strong></div>
      </div>
      <div class="upgrade-grid">${cards}</div>`;

    const footer = `
      <span class="foot-note"><strong>Per-car tuning</strong> · every stage changes real physics · fit nitrous and watch the speedometer climb</span>
      <button type="button" class="btn btn--ghost btn--small" data-modal-close>Back to Start Park</button>`;

    return {
      content,
      footer,
      car,
      stats,
      upgrades,
      perf,
    };
  }

  openLab({ save, context } = {}) {
    this.labSave = this.dealerFallbackSave(save);
    this.labCarId = this.labSave.carId;
    const built = this.buildLab(this.labSave);
    this.openModal({
      kind: 'lab',
      kicker: 'START PARK · TUNING FLOOR',
      title: 'Performance <em>Lab</em>',
      lede: `Parts are fitted to your active car and change real physics — power, top speed, grip, braking and nitrous. Buying an upgrade here updates the car immediately and saves it.`,
      content: built.content,
      footer: built.footer,
      panelClass: 'lab-panel',
    });
  }

  refreshLab() {
    if (this.modalKind !== 'lab') return;
    this.labSave = this.game?.save?.get?.() || this.labSave;
    const scroll = this.modalScroll.scrollTop;
    const built = this.buildLab(this.labSave);
    this.modalContent.innerHTML = built.content;
    this.modalFoot.innerHTML = built.footer;
    this.modalScroll.scrollTop = scroll;
  }

  // ── Race gate: start the Alpine Loop or the Top Speed Run ───────────────────

  openRace({ save, context, performance = null } = {}) {
    const data = this.dealerFallbackSave(save);
    const car = getCar(data.carId);
    const perf = performance || computePerformance(car, data.upgrades?.[car.id] || {});
    const stats = perf.stats;
    const eligible = Boolean(stats.topSpeedNitroMph && stats.topSpeedNitroMph >= 300);
    const trackLength = this.game?.raceScene?.track?.length || 0;
    const lengthLabel = trackLength > 0 ? `${(trackLength / 1000).toFixed(2)} KM` : '≈ 2.5 KM';
    const eligibilityText = eligible
      ? '300 MPH CLUB · READY'
      : car.id === FASTEST_CAR_ID
        ? '300 MPH CLUB · FIT NITROUS + MAX POWER & TOP SPEED PARTS'
        : '300 CLUB · ONLY A FULLY TUNED AVENTADOR SVJ CAN BREAK 300';
    const prize = '1st $500,000 · 2nd $250,000 · 3rd $125,000';
    const speedScene = this.game?.raceScene?.speed;
    const speedLength = speedScene ? Math.max(100, speedScene.endWallX - speedScene.startX) : 2200;

    const content = `
      <div class="race-preview">
        <div class="race-preview-main">
          <h3>Apex Circuit · Alpine Loop</h3>
          <p>A flowing 3-lap GT circuit cut into the mountains above Start Park. Seven AI drivers line up with you; keep it on the tarmac, keep it clean, and take the biggest cheque.</p>
          <div class="callout" style="margin-top:16px">
            <span class="callout-dot"></span>
            <div>
              <strong>The grid is matched to your car</strong>
              <p>Every AI driver scales their pace to your current build, so every car in the garage can win. Upgrades and nitrous make it easier.</p>
            </div>
          </div>
          <ul class="race-list">
            <li>Layout <span>ALPINE LOOP</span></li>
            <li>Circuit length <span>${lengthLabel}</span></li>
            <li>Grid <span>8 CARS · 7 AI</span></li>
            <li>Laps <span>3</span></li>
            <li>Purse <span>${prize}</span></li>
            <li>Clean-race bonus <span>+$50,000</span></li>
          </ul>
        </div>
        <aside class="race-side">
          <div class="race-car-card">
            <div class="section-label"><b>YOUR CAR</b> / READY</div>
            <strong class="race-car-name">${escapeHtml(car.fullName)}</strong>
            <div class="race-car-stats">
              <div><span>Power</span><strong>${stats.powerHp} HP</strong></div>
              <div><span>Top speed</span><strong>${stats.topSpeedMph} MPH</strong></div>
              <div><span>0–60</span><strong>${stats.zeroToSixty}s</strong></div>
            </div>
            <div class="race-eligibility${eligible ? ' is-ready' : ''}">${escapeHtml(eligibilityText)}</div>
          </div>
          <div class="race-cta">
            <button type="button" class="btn btn--primary" data-action="start-race" data-autofocus>
              Start Alpine Loop
              <svg class="btn-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg>
            </button>
            <button type="button" class="btn btn--ghost" data-action="start-speed-run">Top Speed Run · ${(speedLength / 1000).toFixed(1)} km</button>
          </div>
          <p class="race-note">Top Speed Run is a one-way ${(speedLength / 1000).toFixed(1)} km launch down the Apex Speedway. Hold the throttle, fire nitrous, and hit the Smash Zone wall at <strong>300 mph or more</strong> to trigger the full crash sequence. Below 300 the wall simply ends the run with a best-speed slip and another go.</p>
        </aside>
      </div>`;

    const footer = `
      <span class="foot-note">Prize money is paid into your bank immediately at the finish · crashing charges a repair bill</span>
      <button type="button" class="btn btn--ghost btn--small" data-modal-close>Back to Start Park</button>`;

    this.openModal({
      kind: 'race',
      kicker: 'START PARK · CIRCUIT GATE',
      title: 'Apex <em>Circuit</em>',
      lede: 'Five red lights, one mountain loop, and a long straight that ends in a wall. Choose your session.',
      content,
      footer,
    });
  }

  openPause({
    save,
    speedMph,
    cameraMode,
    soundOn,
    qualityLabel = 'Balanced',
    mode = 'park',
    location = 'Start Park',
    resetLabel = 'Reset to start bay',
    manualSavedAt = null,
    manualKind = null,
    saveMessage = null,
    saveError = false,
  }) {
    const inSession = mode !== 'park';
    const savePanel = `
      <div class="pause-save">
        <div class="pause-save-head"><span>MANUAL SAVE &amp; LOAD</span><span id="pause-save-status"${saveError ? ' class="is-error"' : ''}>${escapeHtml(pauseSaveLabel({ manualSavedAt, manualKind, message: saveMessage, error: saveError }))}</span></div>
        <div class="pause-save-actions">
          <button type="button" class="btn btn--ghost btn--small" data-action="save-game">Save game</button>
          <button type="button" class="btn btn--ghost btn--small" data-action="load-game"${manualSavedAt ? '' : ' disabled'}>Load game</button>
        </div>
        <p class="pause-save-note">${
          inSession
            ? 'Save stores a resumable snapshot of this session — lap, checkpoints, race clock, AI positions, your car, speed, nitrous and the speed-run timer — plus career data. Load restores it and leaves the game paused. Autosave keeps running independently.'
            : 'Save stores your garage, bank, upgrades, paint, records, settings and current Start Park position in a separate manual slot. Loading a race or speed-run slot resumes that session. Autosave keeps running independently.'
        }</p>
      </div>`;

    const content = `
      <div class="pause-stats">
        <div><span>Location</span><strong>${escapeHtml(location)}</strong></div>
        <div><span>Bank</span><strong>${formatMoney(save.money)}</strong></div>
        <div><span>Best speed</span><strong>${Math.round(speedMph)} MPH</strong></div>
      </div>
      <div class="pause-toggles">
        <button type="button" class="toggle${soundOn ? ' is-on' : ''}" data-action="toggle-sound">
          <i></i><span class="toggle-label">Engine sound: ${soundOn ? 'On' : 'Off'}</span>
        </button>
        <button type="button" class="toggle is-on" data-action="toggle-camera">
          <i></i><span class="toggle-label">Camera: ${CAMERA_LABELS[cameraMode] || 'Chase'}</span>
        </button>
        <button type="button" class="toggle is-on" data-action="cycle-quality" title="Cycles High, Balanced and Performance graphics">
          <i></i><span class="toggle-label">Graphics: ${qualityLabel}</span>
        </button>
      </div>
      ${savePanel}
      <div class="pause-actions">
        <button type="button" class="btn btn--primary" data-action="resume" data-autofocus>Resume driving</button>
        <button type="button" class="btn btn--ghost btn--small" data-action="reset-car">${escapeHtml(resetLabel)}</button>
        ${
          inSession
            ? '<button type="button" class="btn btn--ghost btn--small" data-action="exit-session">Abandon to Start Park</button>'
            : '<button type="button" class="btn btn--ghost btn--small" data-action="return-title">Return to title</button>'
        }
      </div>
      <p class="pause-hint">${inSession ? 'Esc resumes · R recovers to the track during a race · timers are frozen while paused' : 'Esc resumes · C cycles cameras · R returns to your start bay'}</p>`;

    this.openModal({
      kind: 'pause',
      kicker: 'SESSION ON HOLD',
      title: '<em>Paused</em>',
      lede: inSession
        ? 'The session is frozen exactly where you left it. Save it, load a manual slot, or resume when you are ready to go back out.'
        : 'Take a breath. Start Park will still be here when you get back.',
      content,
      footer: '',
      panelClass: 'pause-panel',
    });
  }

  /** Update the manual save/load panel in place without resetting modal scroll. */
  updatePauseSaveStatus({
    manualSavedAt = null,
    manualKind = null,
    message = null,
    error = false,
  } = {}) {
    if (this.modalKind !== 'pause') return;
    const status = document.getElementById('pause-save-status');
    if (status) {
      status.textContent = pauseSaveLabel({ manualSavedAt, manualKind, message, error });
      status.classList.toggle('is-error', Boolean(error));
    }
    const loadButton = this.modalContent.querySelector('[data-action="load-game"]');
    if (loadButton) loadButton.disabled = !manualSavedAt;
  }

  // ── Telemetry / HUD ─────────────────────────────────────────────────────────

  bindVehicle(vehicle) {
    if (this._telemetryHandler) {
      this.vehicle?.removeEventListener('telemetry', this._telemetryHandler);
    }
    this.vehicle = vehicle;
    this._telemetryHandler = (event) => this.updateTelemetry(event.detail);
    vehicle.addEventListener('telemetry', this._telemetryHandler);
    this.updateTelemetry(vehicle.getTelemetry());
  }

  setTextCached(key, el, value) {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    el.textContent = value;
  }

  updateTelemetry(detail) {
    const mph = detail.speedMph || 0;
    this.setTextCached('speed', this.speedValue, String(Math.round(mph)));
    this.setTextCached('gear', this.gearValue, String(detail.gear));
    const rpm = Math.round((detail.rpm || 0) / 10) * 10;
    this.setTextCached('rpm', this.rpmValue, String(rpm));

    const progress = clamp(mph / SPEEDO_MAX, 0, 1);
    const roundedProgress = Math.round(progress * 1000) / 1000;
    if (this.cache.progress !== roundedProgress) {
      this.cache.progress = roundedProgress;
      this.speedProgress.style.strokeDashoffset = String(100 - roundedProgress * 100);
    }
    const angle = -135 + progress * 270;
    const roundedAngle = Math.round(angle * 10) / 10;
    if (this.cache.needleAngle !== roundedAngle) {
      this.cache.needleAngle = roundedAngle;
      this.speedNeedle.setAttribute('transform', `rotate(${roundedAngle} 170 148)`);
    }
    const rpmPercent = clamp(detail.rpmNorm || 0, 0, 1);
    const rpmWidth = 8 + rpmPercent * 92;
    const roundedRpmWidth = Math.round(rpmWidth * 10) / 10;
    if (this.cache.rpmWidth !== roundedRpmWidth) {
      this.cache.rpmWidth = roundedRpmWidth;
      this.rpmFill.style.width = `${roundedRpmWidth}%`;
    }

    // Nitrous gauge: fill, active glow, and whether a bottle is installed.
    const nitroFuel = clamp(detail.nitroFuel ?? 0, 0, 1);
    const nitroPct = Math.round(nitroFuel * 100);
    if (this.cache.nitroPct !== nitroPct) {
      this.cache.nitroPct = nitroPct;
      this.nitroFill.style.width = `${nitroPct}%`;
    }
    const nitroActive = Boolean(detail.nitroActive);
    const nitroInstalled = Boolean(detail.nitroInstalled);
    if (this.cache.nitroActive !== nitroActive) {
      this.cache.nitroActive = nitroActive;
      this.nitroBox.classList.toggle('is-active', nitroActive);
    }
    if (this.cache.nitroInstalled !== nitroInstalled) {
      this.cache.nitroInstalled = nitroInstalled;
      this.nitroBox.classList.toggle('is-disabled', !nitroInstalled);
      this.nitroKey.textContent = nitroInstalled ? 'SHIFT' : 'NO BOTTLE';
    }

    this.drawMinimap(detail);
  }

  buildSpeedo() {
    const cx = 170;
    const cy = 148;
    const radius = 121;
    const polar = (angleDeg, r) => {
      const a = (angleDeg * Math.PI) / 180;
      return [cx + Math.sin(a) * r, cy - Math.cos(a) * r];
    };
    const [sx, sy] = polar(-135, radius);
    const [ex, ey] = polar(135, radius);
    const path = `M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${radius} ${radius} 0 1 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`;
    document.getElementById('speedo-track').setAttribute('d', path);
    this.speedProgress.setAttribute('d', path);

    const ticksGroup = document.getElementById('speedo-ticks');
    ticksGroup.innerHTML = '';
    for (let mph = 0; mph <= SPEEDO_MAX; mph += 10) {
      const angle = -135 + (mph / SPEEDO_MAX) * 270;
      const major = mph % 20 === 0;
      const [x1, y1] = polar(angle, major ? 112 : 111);
      const [x2, y2] = polar(angle, major ? 98 : 104);
      ticksGroup.appendChild(
        svgEl('line', {
          x1: x1.toFixed(2),
          y1: y1.toFixed(2),
          x2: x2.toFixed(2),
          y2: y2.toFixed(2),
          class: major ? 'major' : 'minor',
        })
      );
    }
    // 60, 120, 180, 240 and 300 mph labels — 180 sits at top dead centre and
    // 300 mph sits at the three-o'clock mark where the smash-zone target lives.
    for (const mph of [60, 120, 180, 240, 300]) {
      const angle = -135 + (mph / SPEEDO_MAX) * 270;
      const [x, y] = polar(angle, 82);
      const text = svgEl('text', { x: x.toFixed(2), y: y.toFixed(2) });
      text.textContent = String(mph);
      ticksGroup.appendChild(text);
    }
  }

  // ── Minimap ─────────────────────────────────────────────────────────────────

  mapPoint(x, z, pad = 14, inner = 324) {
    return {
      x: pad + ((x + 50) / 100) * inner,
      y: pad + ((60 - z) / 100) * inner,
    };
  }

  buildMinimapBackground() {
    const canvas = document.createElement('canvas');
    canvas.width = 352;
    canvas.height = 352;
    const ctx = canvas.getContext('2d');

    // backdrop
    const bg = ctx.createRadialGradient(176, 150, 20, 176, 176, 250);
    bg.addColorStop(0, 'rgba(34, 34, 30, 0.72)');
    bg.addColorStop(1, 'rgba(5, 6, 7, 0.82)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 352, 352);

    // 10 m grid
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.lineWidth = 1;
    for (let v = 0; v <= 100; v += 10) {
      const a = this.mapPoint(-50 + v, 60);
      const b = this.mapPoint(-50 + v, -40);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      const c = this.mapPoint(-50, 60 - v);
      const d = this.mapPoint(50, 60 - v);
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(d.x, d.y);
      ctx.stroke();
    }

    // lot
    const lotTL = this.mapPoint(-48, 56);
    const lotBR = this.mapPoint(48, -38);
    ctx.fillStyle = 'rgba(238, 232, 220, 0.055)';
    ctx.strokeStyle = 'rgba(238, 232, 220, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(lotTL.x, lotTL.y, lotBR.x - lotTL.x, lotBR.y - lotTL.y, 5);
    ctx.fill();
    ctx.stroke();

    // lane
    const laneA = this.mapPoint(0, 2);
    const laneB = this.mapPoint(0, 35);
    ctx.strokeStyle = 'rgba(255,178,87,0.28)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(laneA.x, laneA.y);
    ctx.lineTo(laneB.x, laneB.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // start line & gantry
    const startL = this.mapPoint(-9, 37.6);
    const startR = this.mapPoint(9, 37.6);
    ctx.strokeStyle = 'rgba(238,232,220,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(startL.x, startL.y);
    ctx.lineTo(startR.x, startR.y);
    ctx.stroke();

    const gateL = this.mapPoint(-12, 44);
    const gateR = this.mapPoint(12, 44);
    ctx.strokeStyle = 'rgba(255, 90, 50, 0.8)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(gateL.x, gateL.y);
    ctx.lineTo(gateR.x, gateR.y);
    ctx.stroke();

    // closed circuit line
    const closeL = this.mapPoint(-13.5, 50.6);
    const closeR = this.mapPoint(13.5, 50.6);
    ctx.strokeStyle = 'rgba(255,178,87,0.55)';
    ctx.lineWidth = 3;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(closeL.x, closeL.y);
    ctx.lineTo(closeR.x, closeR.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Start Park arch (south edge)
    const archL = this.mapPoint(-12, -35.4);
    const archR = this.mapPoint(12, -35.4);
    ctx.strokeStyle = 'rgba(238,232,220,0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(archL.x, archL.y);
    ctx.lineTo(archR.x, archR.y);
    ctx.stroke();

    // bays
    const bayL = this.mapPoint(-0.9, -5.2);
    const bayR = this.mapPoint(0.9, -13.2);
    ctx.strokeStyle = 'rgba(255,178,87,0.6)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(bayL.x, bayL.y, bayR.x - bayL.x, bayR.y - bayL.y);

    // buildings
    for (const building of MAP_BUILDINGS) {
      const tl = this.mapPoint(building.x - building.w / 2, building.z + building.d / 2);
      const br = this.mapPoint(building.x + building.w / 2, building.z - building.d / 2);
      ctx.fillStyle = 'rgba(255,178,87,0.13)';
      ctx.strokeStyle = 'rgba(255,178,87,0.46)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y, 2.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 213, 163, 0.75)';
      ctx.font = '700 10px "Inter", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(building.label, (tl.x + br.x) / 2, (tl.y + br.y) / 2);
    }

    // compass tick marks
    ctx.fillStyle = 'rgba(244, 241, 233, 0.35)';
    ctx.font = '600 8px "Inter", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('GATE', 176, 8);

    this.minimapBg = canvas;
  }

  drawMinimap(detail) {
    const ctx = this.minimapCtx;
    if (!ctx) return;
    if (this.raceMiniMode === 'race' && this.raceMap) {
      this.drawRaceMinimap(detail);
      return;
    }
    if (!this.minimapBg) return;
    ctx.clearRect(0, 0, 352, 352);
    ctx.drawImage(this.minimapBg, 0, 0);

    // zone dots
    for (const zone of ZONES) {
      const p = this.mapPoint(zone.x, zone.z);
      const visited = this.visited.has(zone.id);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = visited ? 'rgba(158, 230, 160, 0.2)' : 'rgba(255, 178, 87, 0.22)';
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = visited ? 'rgba(158, 230, 160, 0.92)' : 'rgba(255, 178, 87, 0.95)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.1, 0, Math.PI * 2);
      ctx.fillStyle = visited ? '#9ee6a0' : '#ffb257';
      ctx.fill();
    }

    if (!detail) return;
    const pos = this.mapPoint(detail.x, detail.z);

    // heading wedge
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(detail.yaw || 0);
    ctx.beginPath();
    ctx.moveTo(0, -7.3);
    ctx.lineTo(5.2, 5.5);
    ctx.lineTo(0, 2.9);
    ctx.lineTo(-5.2, 5.5);
    ctx.closePath();
    ctx.fillStyle = '#fff4e2';
    ctx.fill();
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = 'rgba(9, 10, 11, 0.9)';
    ctx.stroke();
    ctx.restore();

    // soft heading beacon in front of the arrow
    const heading = detail.yaw || 0;
    const bx = pos.x + Math.sin(heading) * 13;
    const by = pos.y - Math.cos(heading) * 13;
    const glow = ctx.createRadialGradient(bx, by, 0, bx, by, 14);
    glow.addColorStop(0, 'rgba(255, 178, 87, 0.22)');
    glow.addColorStop(1, 'rgba(255, 178, 87, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(bx, by, 14, 0, Math.PI * 2);
    ctx.fill();
  }

  // ── Race flow UI: countdown, race HUD, race minimap ─────────────────────────

  setCountdown(text) {
    const el = this.countdownEl;
    if (!el) return;
    if (text === null || text === undefined || text === '') {
      el.classList.add('is-hidden');
      el.classList.remove('is-go');
      el.textContent = '';
      this._lastCountdown = null;
      return;
    }
    const value = String(text);
    el.textContent = value;
    el.classList.remove('is-hidden');
    el.classList.toggle('is-go', value === 'GO!');
    if (this._lastCountdown !== value) {
      this._lastCountdown = value;
      this.game?.audio?.beep?.(value === 'GO!' ? 920 : 520, value === 'GO!' ? 0.32 : 0.09, value === 'GO!' ? 0.15 : 0.07);
    }
  }

  enterRaceHud(mode, raceScene) {
    this.app.dataset.mode = mode;
    this.hud.classList.add('race-active');
    this.hud.classList.remove('crash-active');
    this.raceHud.classList.remove('is-hidden');
    this.raceDots = null;
    this.cache.promptId = null;
    this.cache.raceALabel = undefined;
    this.cache.raceAValue = undefined;
    this.cache.raceBLabel = undefined;
    this.cache.raceBValue = undefined;
    this.cache.raceCLabel = undefined;
    this.cache.raceCValue = undefined;
    this.cache.raceDLabel = undefined;
    this.cache.raceDValue = undefined;
    this.setPrompt(null);
    this.setCountdown(null);

    if (mode === 'race') {
      this.raceMiniMode = 'race';
      this.raceHudTitle.textContent = 'ALPINE LOOP';
      this.raceHudStatus.textContent = 'RACE · 3 LAPS';
      this.minimapTitle.textContent = 'ALPINE LOOP';
      this.minimapModeLabel.textContent = 'LIVE TRACK';
      this.hudLocation.innerHTML = 'Alpine Loop <i>· 3 laps</i>';
      if (raceScene?.track) this.buildRaceMinimap(raceScene.track);
    } else {
      this.raceMiniMode = 'park';
      this.raceMap = null;
      this.raceHudTitle.textContent = 'APEX SPEEDWAY';
      this.raceHudStatus.textContent = 'TOP SPEED RUN';
      this.minimapTitle.textContent = 'APEX SPEEDWAY';
      this.minimapModeLabel.textContent = '300 MPH RUN';
      this.hudLocation.innerHTML = 'Apex Speedway <i>· 2.2 km</i>';
    }
    this.raceFields.aLabel.textContent = mode === 'race' ? 'POSITION' : 'TOP SPEED';
    this.raceFields.bLabel.textContent = mode === 'race' ? 'LAP' : 'DISTANCE';
    this.raceFields.cLabel.textContent = mode === 'race' ? 'RACE TIME' : 'RUN TIME';
    this.raceFields.dLabel.textContent = mode === 'race' ? 'BEST LAP' : 'TO SMASH WALL';
    this.raceFields.aValue.textContent = mode === 'race' ? '2 / 8' : '0 MPH';
    this.raceFields.bValue.textContent = mode === 'race' ? '1 / 3' : '0 M';
    this.raceFields.cValue.textContent = mode === 'race' ? '0:00.00' : '0:00.0';
    this.raceFields.dValue.textContent = '—';
  }

  exitRaceHud() {
    this.app.dataset.mode = 'park';
    this.hud.classList.remove('race-active', 'crash-active');
    this.raceHud.classList.add('is-hidden');
    this.raceMiniMode = 'park';
    this.raceMap = null;
    this.raceDots = null;
    this.hudLocation.innerHTML = 'Start Park <i>· 2,140 m</i>';
    this.minimapTitle.textContent = 'START PARK';
    this.minimapModeLabel.textContent = 'LIVE MAP';
    this.cache.promptId = null;
    this.setPrompt(null);
    this.setCountdown(null);
    this.hideCrashCinematic();
  }

  updateRaceHud(data) {
    if (!data || !this.raceHud || this.raceHud.classList.contains('is-hidden')) return;
    const f = this.raceFields;
    this.setTextCached('raceALabel', f.aLabel, data.aLabel || '');
    this.setTextCached('raceAValue', f.aValue, String(data.aValue ?? '—'));
    this.setTextCached('raceBLabel', f.bLabel, data.bLabel || '');
    this.setTextCached('raceBValue', f.bValue, String(data.bValue ?? '—'));
    this.setTextCached('raceCLabel', f.cLabel, data.cLabel || '');
    this.setTextCached('raceCValue', f.cValue, String(data.cValue ?? '—'));
    this.setTextCached('raceDLabel', f.dLabel, data.dLabel || '');
    this.setTextCached('raceDValue', f.dValue, String(data.dValue ?? '—'));
    if (data.mode === 'race') this.raceDots = data.dots || null;
  }

  buildRaceMinimap(track) {
    const samples = track?.samples;
    if (!Array.isArray(samples) || samples.length < 8) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const s of samples) {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.z < minZ) minZ = s.z;
      if (s.z > maxZ) maxZ = s.z;
    }
    const size = 352;
    const pad = 34;
    const scale = (size - pad * 2) / Math.max(maxX - minX, maxZ - minZ);
    const offX = (size - (maxX - minX) * scale) / 2 - minX * scale;
    const offY = (size - (maxZ - minZ) * scale) / 2;
    const project = (x, z) => ({ x: x * scale + offX, y: (maxZ - z) * scale + offY });

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const bg = ctx.createLinearGradient(0, 0, size, size);
    bg.addColorStop(0, 'rgba(22, 24, 27, 0.96)');
    bg.addColorStop(1, 'rgba(8, 9, 10, 0.98)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);
    // subtle terrain contour rings
    ctx.strokeStyle = 'rgba(255, 178, 87, 0.045)';
    ctx.lineWidth = 1;
    for (let r = 50; r <= 160; r += 30) {
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    const path = new Path2D();
    samples.forEach((sample, index) => {
      const p = project(sample.x, sample.z);
      if (index === 0) path.moveTo(p.x, p.y);
      else path.lineTo(p.x, p.y);
    });
    path.closePath();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255, 178, 87, 0.16)';
    ctx.lineWidth = 22;
    ctx.stroke(path);
    ctx.strokeStyle = 'rgba(244, 241, 233, 0.24)';
    ctx.lineWidth = 14;
    ctx.stroke(path);
    ctx.strokeStyle = 'rgba(9, 10, 12, 0.97)';
    ctx.lineWidth = 9;
    ctx.stroke(path);
    ctx.setLineDash([2, 6]);
    ctx.strokeStyle = 'rgba(255, 178, 87, 0.42)';
    ctx.lineWidth = 1.3;
    ctx.stroke(path);
    ctx.setLineDash([]);

    // start / finish tick
    const s0 = samples[0];
    const a = project(s0.x - s0.rx * 8, s0.z - s0.rz * 8);
    const b = project(s0.x + s0.rx * 8, s0.z + s0.rz * 8);
    ctx.strokeStyle = '#f4f1e9';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    this.raceMap = { bg: canvas, project, sampleCount: samples.length };
  }

  drawRaceMinimap(detail) {
    const ctx = this.minimapCtx;
    const map = this.raceMap;
    if (!ctx || !map) return;
    const size = 352;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(map.bg, 0, 0);

    if (this.raceDots?.ais) {
      for (const ai of this.raceDots.ais) {
        const p = map.project(ai.x, ai.z);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 140, 88, 0.85)';
        ctx.fill();
        ctx.lineWidth = 1.3;
        ctx.strokeStyle = 'rgba(9, 10, 11, 0.9)';
        ctx.stroke();
      }
    }

    if (detail) {
      const p = map.project(detail.x, detail.z);
      const heading = detail.yaw || 0;
      const bx = p.x + Math.sin(heading) * 17;
      const by = p.y - Math.cos(heading) * 17;
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 22);
      glow.addColorStop(0, 'rgba(255, 178, 87, 0.28)');
      glow.addColorStop(1, 'rgba(255, 178, 87, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(heading);
      ctx.beginPath();
      ctx.moveTo(0, -9.5);
      ctx.lineTo(6.6, 7.0);
      ctx.lineTo(0, 3.7);
      ctx.lineTo(-6.6, 7.0);
      ctx.closePath();
      ctx.fillStyle = '#fff4e2';
      ctx.fill();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = 'rgba(9, 10, 11, 0.95)';
      ctx.stroke();
      ctx.restore();
    }
  }

  // ── Crash cinematic + result modals ──────────────────────────────────────────

  showCrashCinematic(speedMph) {
    if (!this.crashOverlay) return;
    this.crashOverlaySpeed.textContent = `${Math.round(speedMph)} MPH`;
    this.crashOverlay.classList.remove('is-hidden');
    this.crashOverlay.setAttribute('aria-hidden', 'false');
    this.hud.classList.add('crash-active');
    this.setCountdown(null);
  }

  hideCrashCinematic() {
    if (!this.crashOverlay) return;
    this.crashOverlay.classList.add('is-hidden');
    this.crashOverlay.setAttribute('aria-hidden', 'true');
    this.hud.classList.remove('crash-active');
  }

  openRaceResult(result) {
    const position = result.position || 1;
    const total = result.totalRacers || 8;
    const titleWord =
      position === 1 ? 'Victory' : position <= 3 ? 'Podium Finish' : position === total ? 'Race Complete' : 'Race Complete';
    const place = `P${position}`;
    const cleanClass = result.clean ? '' : ' is-dirty';
    const cleanText = result.clean
      ? 'CLEAN RACE · NO CONTACT · BONUS PAID'
      : `${result.collisions} CONTACT${result.collisions === 1 ? '' : 'S'} · NO CLEAN BONUS`;
    const standings = (result.standings || [])
      .map(
        (row) => `
          <div class="standings-row${row.isPlayer ? ' is-player' : ''}">
            <span class="standing-pos">P${row.position}</span>
            <span class="standing-name">${escapeHtml(row.name)}</span>
            <span class="standing-time">${row.finished ? formatRaceTime(row.finishTime) : 'ON TRACK'}</span>
          </div>`
      )
      .join('');
    const payout = `
      <div class="payout-row"><span>P${position} purse</span><strong>${formatMoney(result.basePrize || 0)}</strong></div>
      <div class="payout-row"><span>Clean-race bonus</span><strong>${formatMoney(result.cleanBonus || 0)}</strong></div>
      <div class="payout-row is-total"><span>Total paid</span><strong>${formatMoney(result.prize || 0)}</strong></div>`;
    const carName = this.game?.carData?.fullName || 'Your car';
    const content = `
      <div class="result-layout">
        <div class="result-hero">
          <div class="result-place">${place}<small>OF ${total} · ALPINE LOOP · 3 LAPS</small></div>
          <h3>${escapeHtml(carName)}</h3>
          <p>${position === 1 ? 'You owned the mountain. The full winner’s purse is already in your bank.' : 'A hard-fought finish on the mountain. Bank the prize, tune the car and come back for the top step.'}</p>
          <span class="result-clean${cleanClass}">${cleanText}</span>
          <div class="result-stats">
            <div class="result-stat"><span>Race time</span><strong>${formatRaceTime(result.raceTime)}</strong></div>
            <div class="result-stat"><span>Best lap</span><strong>${formatRaceTime(result.bestLap)}</strong></div>
          </div>
          <div class="result-payout">${payout}</div>
        </div>
        <div class="result-side">
          <h4>Finishing order</h4>
          <div class="standings">${standings}</div>
        </div>
      </div>`;
    const footer = `
      <span class="foot-note"><strong>${formatMoney(result.prize || 0)}</strong> paid to your bank · best lap ${formatRaceTime(result.bestLap)}</span>
      <button type="button" class="btn btn--ghost btn--small" data-action="exit-session">Return to Start Park</button>
      <button type="button" class="btn btn--primary btn--small" data-action="race-again" data-autofocus>Race again</button>`;

    this.openModal({
      kind: 'race-result',
      kicker: 'ALPINE LOOP · RACE COMPLETE',
      title: `${place} <em>${titleWord}</em>`,
      lede:
        position === 1
          ? 'Lights out, three laps, top step. The grid pays out immediately.'
          : 'The cheque is in the bank. The top step is still waiting.',
      content,
      footer,
      panelClass: 'result-panel',
    });
  }

  openSpeedResult(result) {
    const topSpeed = result.topSpeedMph || 0;
    const carName = this.game?.carData?.fullName || 'Your car';
    const perf = this.game?.vehicle?.performance;
    const nitroTop = perf?.stats?.topSpeedNitroMph;
    let clubHint =
      'The Smash Zone wall ends every run. Hit it at <strong>300 mph or more</strong> to trigger the full cinematic crash.';
    if (nitroTop) {
      clubHint =
        nitroTop >= 300
          ? `This car is rated for <strong>${nitroTop} mph on nitrous</strong>. Keep the throttle pinned, fire the bottle on the long straight and arrive at the wall above 300.`
          : `Your current build tops out at <strong>${nitroTop} mph on nitrous</strong>. Only a fully tuned Aventador SVJ with nitrous can join the 300 mph club.`;
    }
    const content = `
      <div class="result-layout">
        <div class="result-hero speed-result-hero">
          <div class="result-place">${Math.round(topSpeed)} <em>MPH</em><small>TOP SPEED · APEX SPEEDWAY</small></div>
          <h3>${escapeHtml(carName)}</h3>
          <p>The Smash Zone wall ended the run before you could join the 300 mph club. No engine damage this time — only pride and a best-speed slip.</p>
          <div class="result-stats">
            <div class="result-stat"><span>Distance</span><strong>${Math.round(result.distance || 0).toLocaleString('en-US')} <i>M</i></strong></div>
            <div class="result-stat"><span>Run time</span><strong>${formatRunTime(result.time || 0)}</strong></div>
            <div class="result-stat"><span>Wall contact</span><strong>&lt; 300 <i>MPH</i></strong></div>
            <div class="result-stat"><span>Best top speed</span><strong>${Math.round(result.best || topSpeed)} <i>MPH</i></strong></div>
          </div>
        </div>
        <div class="result-side">
          <h4>How to join the 300 mph club</h4>
          <div class="callout">
            <span class="callout-dot"></span>
            <div>
              <strong>Throttle + bottle + distance</strong>
              <p>${clubHint}</p>
            </div>
          </div>
          <div class="callout" style="margin-top:10px">
            <span class="callout-dot"></span>
            <div>
              <strong>Crash physics are real</strong>
              <p>Arrive at 300+ mph and the front engine breaks on impact, the chassis crumples, fire and debris follow, and the repair bill is charged before you return to Start Park.</p>
            </div>
          </div>
        </div>
      </div>`;
    const footer = `
      <span class="foot-note"><strong>${Math.round(result.best || topSpeed)} MPH</strong> best top speed saved</span>
      <button type="button" class="btn btn--ghost btn--small" data-action="exit-session">Return to Start Park</button>
      <button type="button" class="btn btn--primary btn--small" data-action="run-again" data-autofocus>Run again</button>`;

    this.openModal({
      kind: 'speed-result',
      kicker: 'APEX SPEEDWAY · TOP SPEED RUN',
      title: 'Run <em>Ended</em>',
      lede: 'The wall wins this round. Bank the data and go again for the 300 mph club.',
      content,
      footer,
      panelClass: 'result-panel',
    });
  }

  openCrashReport(report) {
    const paid = Math.max(0, Math.round(report.paid || 0));
    const cost = Math.max(0, Math.round(report.repairCost || 0));
    const waived = Math.max(0, cost - paid);
    const speed = Math.round(report.speedMph || 300);
    const carName = report.carName || this.game?.carData?.fullName || 'Your car';
    const after = Number.isFinite(report.moneyAfter) ? report.moneyAfter : this.game?.save?.data?.money ?? 0;
    const content = `
      <div class="result-layout">
        <div class="result-hero crash-report-hero">
          <div class="result-place">${speed}<small>MPH IMPACT · FRONT ENGINE DESTROYED</small></div>
          <h3>${escapeHtml(carName)}</h3>
          <p>The front end took the entire hit. The engine broke on impact, the hood is somewhere behind you, and the crash crew has already towed the car back to Start Park.</p>
          <div class="result-stats">
            <div class="result-stat"><span>Impact speed</span><strong>${speed} <i>MPH</i></strong></div>
            <div class="result-stat"><span>Repair cost</span><strong>${formatMoney(cost)}</strong></div>
            <div class="result-stat"><span>Insurance covered</span><strong>${formatMoney(waived)}</strong></div>
            <div class="result-stat"><span>Paid from bank</span><strong>${formatMoney(paid)}</strong></div>
          </div>
          <div class="result-payout">
            <div class="payout-row is-total"><span>Bank after repair</span><strong>${formatMoney(after)}</strong></div>
          </div>
        </div>
        <div class="result-side">
          <h4>Damage report</h4>
          <ul class="crash-damage-list">
            <li><b>Front-mounted engine</b> · block cracked on impact <span>DESTROYED</span></li>
            <li><b>Hood and front bumper</b> · torn off and thrown down the runway <span>REPLACED</span></li>
            <li><b>Radiators and intercoolers</b> · punctured by debris <span>REPLACED</span></li>
            <li><b>Front crash structure</b> · crumpled to absorb the hit <span>REBUILT</span></li>
            <li><b>Bent hood and grille</b> · recovered from the crash site <span>REFITTED</span></li>
          </ul>
          <div class="callout" style="margin-top:12px">
            <span class="callout-dot"></span>
            <div>
              <strong>300 mph club · entry accepted</strong>
              <p>You reached the Smash Zone at ${speed} mph. Your best top speed and crash count are saved. The car is repaired and ready in Start Park, with every upgrade still fitted.</p>
            </div>
          </div>
        </div>
      </div>`;
    const label = paid > 0 ? `Pay ${formatMoney(paid)} & repair — return to Start Park` : 'Return to Start Park';
    const footer = `
      <span class="foot-note">Repairs are charged once · the car returns to Start Park in one piece</span>
      <button type="button" class="btn btn--primary btn--small" data-action="repair-return" data-autofocus>${label}</button>`;

    this.openModal({
      kind: 'crash',
      kicker: 'IMPACT REPORT · 300 MPH CLUB',
      title: 'Engine <em>Destroyed</em>',
      lede: 'The 300 mph crash is over. The engine did not survive — here is the bill.',
      content,
      footer,
      panelClass: 'crash-panel',
    });
  }


}
