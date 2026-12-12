(() => {
  'use strict';

  if (window.__instaLandscapeInstalled) return;
  window.__instaLandscapeInstalled = true;

  const CSS_TEXT = `__IL_CSS_PLACEHOLDER__`;

  const state = {
    activeVideo: null,
    hoveredVideo: null,
    angle: 0, // 0, 90, 180, 270 (or -90 normalized to 270)
    theater: false,
    fillMode: false, // false = contain (no crop), true = cover/zoom
    cropBars: false, // true = zoom & crop baked-in top/bottom black bars (16:9 inside 9:16)
    keepRotation: false,
    speed: 1.0,
    fullscreen: false,
    topmost: false,
    lastUrl: location.href,
    lastWheelNavAt: 0,
    scrollNavigatingUntil: 0,
    lastScrolledFromVideo: null,
    pillHideTimer: null,
    toastTimer: null,
    isSeeking: false,
  };

  const savedStyles = new WeakMap();

  // ---- Safe DOM helpers (Trusted Types compliant: zero innerHTML) ----
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'title') node.title = v;
      else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else {
        node.setAttribute(k, v);
      }
    }
    for (const child of children) {
      if (child) node.appendChild(child);
    }
    return node;
  }

  function svgIcon(paths, viewBox = '0 0 24 24') {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    for (const d of paths) {
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    }
    return svg;
  }

  const ICONS = {
    rotateLeft: () => svgIcon([
      'M3 12a9 9 0 1 0 3-6.7L3 8',
      'M3 3v5h5',
    ]),
    rotateRight: () => svgIcon([
      'M21 12a9 9 0 1 1-3-6.7L21 8',
      'M21 3v5h-5',
    ]),
    landscape: () => svgIcon([
      'M3 6h18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z',
      'M9 12l5-3v6l-5-3z',
    ]),
    theater: () => svgIcon([
      'M8 3H5a2 2 0 0 0-2 2v3',
      'M21 8V5a2 2 0 0 0-2-2h-3',
      'M3 16v3a2 2 0 0 0 2 2h3',
      'M16 21h3a2 2 0 0 0 2-2v-3',
    ]),
    reset: () => svgIcon([
      'M18 6L6 18',
      'M6 6l12 12',
    ]),
    play: () => svgIcon(['M7 4l13 8-13 8V4z']),
    pause: () => svgIcon(['M6 4h4v16H6z', 'M14 4h4v16h-4z']),
    volumeOn: () => svgIcon([
      'M11 5L6 9H2v6h4l5 4V5z',
      'M15.5 8.5a5 5 0 0 1 0 7',
      'M19 5a10 10 0 0 1 0 14',
    ]),
    volumeOff: () => svgIcon([
      'M11 5L6 9H2v6h4l5 4V5z',
      'M23 9l-6 6',
      'M17 9l6 6',
    ]),
    pin: () => svgIcon([
      'M12 17v5',
      'M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z',
    ]),
    pip: () => svgIcon([
      'M21 15a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
      'M12 10h7v5h-7z',
    ]),
    crop: () => svgIcon([
      'M6 2v14a2 2 0 0 0 2 2h14',
      'M18 22V8a2 2 0 0 0-2-2H2',
    ]),
    chevronUp: () => svgIcon(['M18 15l-6-6-6 6']),
    chevronDown: () => svgIcon(['M6 9l6 6 6-6']),
    zoom: () => svgIcon([
      'M15 3h6v6',
      'M9 21H3v-6',
      'M21 3l-7 7',
      'M3 21l7-7',
    ]),
  };

  function postIpc(msg) {
    try {
      if (window.ipc && typeof window.ipc.postMessage === 'function') {
        window.ipc.postMessage(JSON.stringify(msg));
      }
    } catch (_) {}
  }

  // ---- UI Elements ----
  let styleEl, backdropEl, hudRoot, quickPill, playerBar, toastEl;
  let seekEl, curTimeEl, durTimeEl, volEl, playBtn, muteBtn, theaterBtn, fillBtn, cropBarsBtn, pinBtn, pipBtn, speedBtn, angleBadge;
  let pillRotateLeftBtn, pillRotateRightBtn, pillTheaterBtn, pillResetBtn;

  function ensureUI() {
    if (hudRoot && hudRoot.isConnected) return;
    const root = document.documentElement;
    if (!root) return;

    if (!styleEl || !styleEl.isConnected) {
      styleEl = document.createElement('style');
      styleEl.id = 'il-injected-style';
      styleEl.textContent = CSS_TEXT;
      (document.head || root).appendChild(styleEl);
    }

    backdropEl = el('div', { id: 'il-backdrop', popover: 'manual' });
    backdropEl.addEventListener('click', () => {
      if (state.theater) {
        state.theater = false;
        applyTransform();
      }
    });

    hudRoot = el('div', { id: 'il-hud-root', popover: 'manual' });

    // Quick floating pill near the active video
    pillRotateLeftBtn = el('button', {
      class: 'il-btn',
      title: 'Rotate -90° CCW (Q) — make sideways video landscape',
      onClick: (e) => { e.stopPropagation(); rotateBy(-90); },
    }, [ICONS.rotateLeft()]);

    pillRotateRightBtn = el('button', {
      class: 'il-btn',
      title: 'Rotate +90° CW (E / R) — make sideways video landscape',
      onClick: (e) => { e.stopPropagation(); rotateBy(90); },
    }, [ICONS.rotateRight(), el('span', { text: 'Landscape' })]);

    pillTheaterBtn = el('button', {
      class: 'il-btn',
      title: 'Theater / Expand Landscape (T)',
      onClick: (e) => { e.stopPropagation(); toggleTheater(); },
    }, [ICONS.theater()]);

    pillResetBtn = el('button', {
      class: 'il-btn',
      title: 'Reset to original Instagram view (0 / Esc)',
      onClick: (e) => { e.stopPropagation(); resetAll(); },
    }, [ICONS.reset()]);
    pillResetBtn.style.display = 'none';

    quickPill = el('div', { id: 'il-quick-pill' }, [
      pillRotateLeftBtn,
      pillRotateRightBtn,
      el('div', { class: 'il-sep' }),
      pillTheaterBtn,
      pillResetBtn,
    ]);

    quickPill.addEventListener('mouseenter', () => clearTimeout(state.pillHideTimer));

    // Bottom cinema playback bar
    playBtn = el('button', {
      class: 'il-btn',
      title: 'Play / Pause (Space)',
      onClick: (e) => { e.stopPropagation(); togglePlay(); },
    }, [ICONS.play()]);

    muteBtn = el('button', {
      class: 'il-btn',
      title: 'Mute / Unmute (M)',
      onClick: (e) => { e.stopPropagation(); toggleMute(); },
    }, [ICONS.volumeOn()]);

    volEl = el('input', {
      id: 'il-volume',
      type: 'range',
      min: '0',
      max: '1',
      step: '0.02',
      value: '1',
      title: 'Volume',
    });
    volEl.addEventListener('input', (e) => {
      e.stopPropagation();
      const v = state.activeVideo;
      if (!v) return;
      const val = parseFloat(volEl.value);
      v.volume = val;
      v.muted = val === 0;
      syncPlayerBar();
    });

    curTimeEl = el('span', { class: 'il-time', text: '0:00' });
    durTimeEl = el('span', { class: 'il-time', text: '0:00' });
    seekEl = el('input', {
      id: 'il-seek',
      type: 'range',
      min: '0',
      max: '100',
      step: '0.1',
      value: '0',
    });
    seekEl.addEventListener('pointerdown', () => { state.isSeeking = true; });
    seekEl.addEventListener('pointerup', () => { state.isSeeking = false; });
    seekEl.addEventListener('input', (e) => {
      e.stopPropagation();
      const v = state.activeVideo;
      if (v && Number.isFinite(v.duration) && v.duration > 0) {
        v.currentTime = (parseFloat(seekEl.value) / 100) * v.duration;
        curTimeEl.textContent = formatTime(v.currentTime);
      }
    });

    angleBadge = el('span', { class: 'il-badge', text: '0°' });

    const barRotLeft = el('button', {
      class: 'il-btn',
      title: 'Rotate -90° (Q)',
      onClick: (e) => { e.stopPropagation(); rotateBy(-90); },
    }, [ICONS.rotateLeft()]);

    const barRotRight = el('button', {
      class: 'il-btn',
      title: 'Rotate +90° (E)',
      onClick: (e) => { e.stopPropagation(); rotateBy(90); },
    }, [ICONS.rotateRight()]);

    fillBtn = el('button', {
      class: 'il-btn',
      title: 'Toggle Fit / Fill Crop',
      onClick: (e) => {
        e.stopPropagation();
        state.fillMode = !state.fillMode;
        applyTransform();
        showToast(state.fillMode ? 'Video: Fill Frame' : 'Video: Fit Full Frame');
      },
    }, [ICONS.crop(), el('span', { text: 'Fit' })]);

    cropBarsBtn = el('button', {
      class: 'il-btn',
      title: 'Zoom & Crop Black Bars to 16:9 (Z)',
      onClick: (e) => {
        e.stopPropagation();
        toggleCropBars();
      },
    }, [ICONS.zoom(), el('span', { text: '16:9' })]);

    const prevReelBtn = el('button', {
      class: 'il-btn',
      title: 'Previous Reel / Video (Up Arrow)',
      onClick: (e) => { e.stopPropagation(); scrollReel(-1); },
    }, [ICONS.chevronUp()]);

    const nextReelBtn = el('button', {
      class: 'il-btn',
      title: 'Next Reel / Video (Down Arrow)',
      onClick: (e) => { e.stopPropagation(); scrollReel(1); },
    }, [ICONS.chevronDown()]);

    speedBtn = el('button', {
      class: 'il-btn',
      title: 'Playback Speed',
      onClick: (e) => { e.stopPropagation(); cycleSpeed(); },
    }, [el('span', { text: '1x' })]);

    pinBtn = el('button', {
      class: 'il-btn',
      title: 'Keep rotation across next Reels',
      onClick: (e) => {
        e.stopPropagation();
        state.keepRotation = !state.keepRotation;
        pinBtn.classList.toggle('il-active', state.keepRotation);
        showToast(state.keepRotation ? 'Keep rotation ON for next Reels' : 'Auto-reset on next Reel');
      },
    }, [ICONS.pin()]);

    pipBtn = el('button', {
      class: 'il-btn',
      title: 'Always on Top Window (P)',
      onClick: (e) => {
        e.stopPropagation();
        state.topmost = !state.topmost;
        pipBtn.classList.toggle('il-active', state.topmost);
        postIpc({ type: 'set_topmost', value: state.topmost });
        showToast(state.topmost ? 'Always on Top: ON' : 'Always on Top: OFF');
      },
    }, [ICONS.pip()]);

    theaterBtn = el('button', {
      class: 'il-btn',
      title: 'Fullscreen Window (F)',
      onClick: (e) => {
        e.stopPropagation();
        state.fullscreen = !state.fullscreen;
        if (state.fullscreen) state.theater = true;
        postIpc({ type: 'set_fullscreen', value: state.fullscreen });
        setTimeout(applyTransform, 80);
      },
    }, [ICONS.theater(), el('span', { text: 'Full' })]);

    const closeBtn = el('button', {
      class: 'il-btn',
      title: 'Exit Landscape View (Esc)',
      onClick: (e) => { e.stopPropagation(); resetAll(); },
    }, [ICONS.reset(), el('span', { text: 'Exit' })]);

    playerBar = el('div', { id: 'il-player-bar' }, [
      el('div', { class: 'il-scrub-row' }, [curTimeEl, seekEl, durTimeEl]),
      el('div', { class: 'il-controls-row' }, [
        el('div', { class: 'il-group' }, [playBtn, muteBtn, volEl, prevReelBtn, nextReelBtn]),
        el('div', { class: 'il-group' }, [barRotLeft, angleBadge, barRotRight, cropBarsBtn, fillBtn, speedBtn]),
        el('div', { class: 'il-group' }, [pinBtn, pipBtn, theaterBtn, closeBtn]),
      ]),
    ]);

    toastEl = el('div', { id: 'il-toast' });

    hudRoot.appendChild(quickPill);
    hudRoot.appendChild(playerBar);
    hudRoot.appendChild(toastEl);

    root.appendChild(backdropEl);
    root.appendChild(hudRoot);

    safeShowPopover(hudRoot);
  }

  function safeShowPopover(node) {
    if (!node || !node.isConnected) return;
    try {
      if (!node.matches(':popover-open')) node.showPopover();
    } catch (_) {}
  }

  function safeHidePopover(node) {
    if (!node || !node.isConnected) return;
    try {
      if (node.matches(':popover-open')) node.hidePopover();
    } catch (_) {}
  }

  function bringHudToFront() {
    if (!hudRoot || !hudRoot.isConnected) return;
    try {
      if (hudRoot.matches(':popover-open')) hudRoot.hidePopover();
      hudRoot.showPopover();
    } catch (_) {}
  }

  function showToast(text) {
    ensureUI();
    toastEl.textContent = text;
    toastEl.classList.add('il-show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      toastEl.classList.remove('il-show');
    }, 1800);
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function isEnhanced() {
    return state.angle !== 0 || state.theater || state.cropBars;
  }

  // ---- Video Detection ----
  function findBestVideo() {
    const videos = Array.from(document.querySelectorAll('video')).filter((v) => {
      if (!v.isConnected) return false;
      const targetRect = (v === state.activeVideo && isEnhanced() && v.parentElement)
        ? v.parentElement.getBoundingClientRect()
        : v.getBoundingClientRect();
      return targetRect.width >= 120 && targetRect.height >= 120;
    });

    if (videos.length === 0) return null;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cx = vw / 2;
    const cy = vh / 2;

    let best = null;
    let bestScore = -Infinity;

    for (const v of videos) {
      const rect = (v === state.activeVideo && isEnhanced() && v.parentElement)
        ? v.parentElement.getBoundingClientRect()
        : v.getBoundingClientRect();

      const visW = Math.max(0, Math.min(rect.right, vw) - Math.max(rect.left, 0));
      const visH = Math.max(0, Math.min(rect.bottom, vh) - Math.max(rect.top, 0));
      const visArea = visW * visH;
      if (visArea <= 0) continue;

      const rcx = rect.left + rect.width / 2;
      const rcy = rect.top + rect.height / 2;
      const dist = Math.hypot(rcx - cx, rcy - cy);

      let score = visArea - dist * 120;
      if (!v.paused && !v.ended) score += 250000;
      if (v === state.hoveredVideo) score += 120000;
      if (v === state.activeVideo && isEnhanced()) score += 180000;

      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }

    return best;
  }

  // ---- Style Save / Restore ----
  function saveOriginalVideoStyle(v) {
    if (savedStyles.has(v)) return;
    savedStyles.set(v, {
      width: v.style.width,
      height: v.style.height,
      left: v.style.left,
      top: v.style.top,
      transform: v.style.transform,
      objectFit: v.style.objectFit,
      popover: v.getAttribute('popover'),
    });
  }

  function restoreVideo(v) {
    if (!v) return;
    safeHidePopover(v);
    v.classList.remove('il-active-video');
    v.style.removeProperty('--il-left');
    v.style.removeProperty('--il-top');
    v.style.removeProperty('--il-w');
    v.style.removeProperty('--il-h');
    v.style.removeProperty('--il-transform');
    v.style.removeProperty('--il-fit');
    v.style.removeProperty('--il-clip');
    const orig = savedStyles.get(v);
    if (orig) {
      v.style.width = orig.width;
      v.style.height = orig.height;
      v.style.left = orig.left;
      v.style.top = orig.top;
      v.style.transform = orig.transform;
      v.style.objectFit = orig.objectFit;
      if (orig.popover === null) v.removeAttribute('popover');
      else v.setAttribute('popover', orig.popover);
      savedStyles.delete(v);
    }
  }

  // ---- Layout & Rotation Geometry ----
  function computeStageBounds() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    if (state.theater || state.fullscreen) {
      return {
        cx: vw / 2,
        cy: Math.max(vh * 0.45, vh / 2 - 42),
        availW: vw * 0.94,
        availH: Math.max(240, vh - 136),
      };
    }

    // In-Instagram Landscape mode: leave room for left nav rail and right action rail
    let leftPad = vw > 950 ? 88 : 24;
    const nav = document.querySelector('nav');
    if (nav) {
      const nr = nav.getBoundingClientRect();
      if (nr.width > 40 && nr.width < 320 && nr.right > 0 && nr.right < vw * 0.4) {
        leftPad = Math.max(leftPad, nr.right + 18);
      }
    }
    const rightPad = vw > 950 ? 150 : 24;
    const usableW = Math.max(320, vw - leftPad - rightPad);

    return {
      cx: leftPad + usableW / 2,
      cy: Math.max(200, (vh - 96) / 2),
      availW: usableW * 0.94,
      availH: Math.max(240, vh - 144),
    };
  }

  function applyTransform() {
    ensureUI();
    const v = state.activeVideo;

    if (!v || !v.isConnected || !isEnhanced()) {
      if (v) restoreVideo(v);
      safeHidePopover(backdropEl);
      backdropEl.classList.remove('il-visible', 'il-theater');
      playerBar.classList.remove('il-open');
      pillResetBtn.style.display = 'none';
      pillRotateRightBtn.classList.remove('il-active');
      pillRotateLeftBtn.classList.remove('il-active');
      pillTheaterBtn.classList.remove('il-active');
      positionQuickPill();
      return;
    }

    saveOriginalVideoStyle(v);

    // Determine intrinsic aspect ratio
    const vw = v.videoWidth || v.getBoundingClientRect().width || 1080;
    const vh = v.videoHeight || v.getBoundingClientRect().height || 1920;
    const normAngle = ((state.angle % 360) + 360) % 360;
    const rotated90 = normAngle === 90 || normAngle === 270;

    const { cx, cy, availW, availH } = computeStageBounds();

    let baseW, baseH;
    if (rotated90) {
      // Visual width = baseH, visual height = baseW
      baseH = Math.min(availW, availH * (vh / vw));
      baseW = baseH * (vw / vh);
    } else {
      baseW = Math.min(availW, availH * (vw / vh));
      baseH = baseW * (vh / vw);
    }

    v.setAttribute('popover', 'manual');
    v.classList.add('il-active-video');
    v.style.setProperty('--il-w', `${Math.round(baseW)}px`);
    v.style.setProperty('--il-h', `${Math.round(baseH)}px`);
    v.style.setProperty('--il-left', `${Math.round(cx)}px`);
    v.style.setProperty('--il-top', `${Math.round(cy)}px`);

    let transformStr = `translate(-50%, -50%) rotate(${state.angle}deg)`;
    let clipStr = 'none';

    if (state.cropBars) {
      if (!rotated90 && vw < vh) {
        const innerH = baseW * (9 / 16);
        if (innerH < baseH * 0.92) {
          const cropPct = ((baseH - innerH) / 2 / baseH) * 100;
          const zoom = Math.min(availW / baseW, availH / innerH);
          clipStr = `inset(${cropPct.toFixed(2)}% 0% round 6px)`;
          transformStr += ` scale(${zoom.toFixed(4)})`;
        } else {
          transformStr += ' scale(1.33)';
        }
      } else {
        transformStr += ' scale(1.33)';
      }
    }

    v.style.setProperty('--il-transform', transformStr);
    v.style.setProperty('--il-clip', clipStr);
    v.style.setProperty('--il-fit', state.fillMode ? 'cover' : 'contain');
    v.playbackRate = state.speed;

    // Layer order: backdrop -> video -> hudRoot
    safeShowPopover(backdropEl);
    backdropEl.classList.add('il-visible');
    backdropEl.classList.toggle('il-theater', state.theater);

    safeShowPopover(v);
    bringHudToFront();

    playerBar.classList.add('il-open');
    pillResetBtn.style.display = 'inline-flex';
    pillRotateRightBtn.classList.toggle('il-active', normAngle === 90);
    pillRotateLeftBtn.classList.toggle('il-active', normAngle === 270);
    pillTheaterBtn.classList.toggle('il-active', state.theater);
    if (cropBarsBtn) cropBarsBtn.classList.toggle('il-active', state.cropBars);
    if (theaterBtn) theaterBtn.classList.toggle('il-active', state.fullscreen);

    const displayDeg = normAngle === 270 ? '-90°' : `${normAngle}°`;
    angleBadge.textContent = displayDeg;

    const fillLabel = fillBtn.querySelector('span');
    if (fillLabel) fillLabel.textContent = state.fillMode ? 'Fill' : 'Fit';

    syncPlayerBar();
    positionQuickPill();
  }

  function positionQuickPill() {
    if (!quickPill) return;
    const v = state.activeVideo;
    if (!v || !v.isConnected) {
      quickPill.classList.remove('il-show');
      return;
    }

    if (isEnhanced()) {
      // Dock unobtrusively at top-right when Cinema Bar is open at bottom
      quickPill.style.left = 'auto';
      quickPill.style.right = '18px';
      quickPill.style.top = '16px';
      quickPill.classList.add('il-show');
      return;
    }

    const rect = v.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 120) {
      quickPill.classList.remove('il-show');
      return;
    }

    const pillW = quickPill.offsetWidth || 210;
    const left = Math.max(12, Math.min(window.innerWidth - pillW - 12, rect.left + rect.width / 2 - pillW / 2));
    const top = Math.max(12, Math.min(window.innerHeight - 54, rect.top + 12));

    quickPill.style.right = 'auto';
    quickPill.style.left = `${Math.round(left)}px`;
    quickPill.style.top = `${Math.round(top)}px`;
    quickPill.classList.add('il-show');
  }

  // ---- Actions ----
  function ensureActiveVideo() {
    const found = findBestVideo();
    if (found && found !== state.activeVideo) {
      if (state.activeVideo) restoreVideo(state.activeVideo);
      state.activeVideo = found;
      bindVideoEvents(found);
    }
    return state.activeVideo;
  }

  function rotateBy(delta) {
    const v = ensureActiveVideo();
    if (!v) {
      showToast('No video found on screen');
      return;
    }
    state.angle = (state.angle + delta) % 360;
    applyTransform();
    const norm = ((state.angle % 360) + 360) % 360;
    const label = norm === 0 ? 'Reset 0°' : norm === 270 ? 'Landscape (-90°)' : norm === 90 ? 'Landscape (+90°)' : 'Flipped 180°';
    showToast(label);
  }

  function smartCycleRotate() {
    const v = ensureActiveVideo();
    if (!v) return;
    const norm = ((state.angle % 360) + 360) % 360;
    // Most tilt-phone Reels are fixed by -90° first, then +90°, then 0°
    if (norm === 0) state.angle = -90;
    else if (norm === 270) state.angle = 90;
    else if (norm === 90) state.angle = 180;
    else state.angle = 0;
    applyTransform();
    const nextNorm = ((state.angle % 360) + 360) % 360;
    showToast(nextNorm === 0 ? 'Reset 0°' : nextNorm === 270 ? 'Landscape (-90°)' : nextNorm === 90 ? 'Landscape (+90°)' : '180°');
  }

  function toggleTheater() {
    const v = ensureActiveVideo();
    if (!v) return;
    state.theater = !state.theater;
    applyTransform();
    showToast(state.theater ? 'Theater Mode: ON' : 'Theater Mode: OFF');
  }

  function toggleCropBars() {
    const v = ensureActiveVideo();
    if (!v) return;
    state.cropBars = !state.cropBars;
    if (state.cropBars && !state.theater && state.angle === 0) {
      state.theater = true;
    }
    applyTransform();
    showToast(state.cropBars ? '16:9 Crop Bars: ON' : '16:9 Crop Bars: OFF');
  }

  function resetAll() {
    state.angle = 0;
    state.theater = false;
    state.cropBars = false;
    if (state.fullscreen) {
      state.fullscreen = false;
      postIpc({ type: 'set_fullscreen', value: false });
    }
    applyTransform();
  }

  // ---- Scroll Support in Fullscreen / Theater ----
  function findScrollContainer(video) {
    let el = video ? video.parentElement : null;
    while (el && el !== document.body && el !== document.documentElement) {
      const style = getComputedStyle(el);
      const oy = style.overflowY;
      if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 20) {
        return el;
      }
      el = el.parentElement;
    }
    return document.scrollingElement || document.documentElement || document.body;
  }

  function isReelsContext(scroller) {
    if (location.pathname.startsWith('/reels') || location.pathname.startsWith('/reel/')) return true;
    if (scroller && scroller !== document.documentElement && scroller !== document.body) {
      const snap = getComputedStyle(scroller).scrollSnapType || '';
      if (snap.includes('y')) return true;
    }
    return false;
  }

  function scrollReel(dir) {
    const prev = state.activeVideo;
    const scroller = findScrollContainer(prev);
    const curTop = prev
      ? (prev.parentElement ? prev.parentElement.getBoundingClientRect().top : prev.getBoundingClientRect().top)
      : 0;

    // Look for adjacent video mounted in DOM before restoring
    const candidates = Array.from(document.querySelectorAll('video'))
      .filter((v) => v !== prev && v.isConnected)
      .map((v) => ({ v, top: v.getBoundingClientRect().top, h: v.getBoundingClientRect().height }))
      .filter((item) => item.h >= 120);

    let target = null;
    if (dir > 0) {
      candidates.sort((a, b) => a.top - b.top);
      target = candidates.find((c) => c.top > curTop + 80)?.v || null;
    } else {
      candidates.sort((a, b) => b.top - a.top);
      target = candidates.find((c) => c.top < curTop - 80)?.v || null;
    }

    // Release current video from Top Layer so Instagram scrolls cleanly
    state.lastScrolledFromVideo = prev;
    state.scrollNavigatingUntil = Date.now() + 480;
    if (prev) {
      restoreVideo(prev);
      state.activeVideo = null;
    }
    if (!state.keepRotation) {
      state.angle = 0;
      state.cropBars = false;
    }

    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (scroller) {
      const step = Math.max(scroller.clientHeight * 0.9, window.innerHeight * 0.85, 500);
      scroller.scrollBy({ top: dir * step, behavior: 'smooth' });
    }

    // Quickly attach Theater/Fullscreen to the newly scrolled-in Reel
    setTimeout(checkActiveContext, 180);
    setTimeout(checkActiveContext, 360);
    setTimeout(checkActiveContext, 560);
  }

  function togglePlay() {
    const v = state.activeVideo;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
    syncPlayerBar();
  }

  function toggleMute() {
    const v = state.activeVideo;
    if (!v) return;
    v.muted = !v.muted;
    if (!v.muted && v.volume === 0) v.volume = 0.7;
    syncPlayerBar();
  }

  function cycleSpeed() {
    const speeds = [1, 1.25, 1.5, 2, 0.75];
    const idx = speeds.indexOf(state.speed);
    state.speed = speeds[(idx + 1) % speeds.length];
    if (state.activeVideo) state.activeVideo.playbackRate = state.speed;
    const label = speedBtn.querySelector('span');
    if (label) label.textContent = `${state.speed}x`;
    showToast(`Speed: ${state.speed}x`);
  }

  function setButtonIcon(btn, iconNode) {
    while (btn.firstChild) btn.removeChild(btn.firstChild);
    btn.appendChild(iconNode);
  }

  function syncPlayerBar() {
    const v = state.activeVideo;
    if (!v || !playerBar) return;

    setButtonIcon(playBtn, v.paused ? ICONS.play() : ICONS.pause());
    setButtonIcon(muteBtn, (v.muted || v.volume === 0) ? ICONS.volumeOff() : ICONS.volumeOn());
    volEl.value = v.muted ? '0' : String(v.volume ?? 1);

    if (Number.isFinite(v.duration) && v.duration > 0) {
      durTimeEl.textContent = formatTime(v.duration);
      curTimeEl.textContent = formatTime(v.currentTime);
      if (!state.isSeeking) {
        seekEl.value = String((v.currentTime / v.duration) * 100);
      }
    }
  }

  const boundVideos = new WeakSet();
  function bindVideoEvents(v) {
    if (!v || boundVideos.has(v)) return;
    boundVideos.add(v);

    v.addEventListener('click', (e) => {
      if (v === state.activeVideo && isEnhanced()) {
        e.preventDefault();
        e.stopPropagation();
        togglePlay();
      }
    }, true);

    v.addEventListener('timeupdate', () => {
      if (v === state.activeVideo && isEnhanced()) syncPlayerBar();
    });
    v.addEventListener('play', () => {
      if (v === state.activeVideo && isEnhanced()) syncPlayerBar();
    });
    v.addEventListener('pause', () => {
      if (v === state.activeVideo && isEnhanced()) syncPlayerBar();
    });
    v.addEventListener('volumechange', () => {
      if (v === state.activeVideo && isEnhanced()) syncPlayerBar();
    });
    v.addEventListener('loadedmetadata', () => {
      if (v === state.activeVideo && isEnhanced()) applyTransform();
    });
  }

  // ---- Track scrolling / navigation between Reels ----
  function checkActiveContext() {
    ensureUI();

    if (location.href !== state.lastUrl) {
      state.lastUrl = location.href;
      if (isEnhanced()) {
        if (!state.keepRotation) {
          state.angle = 0;
          state.cropBars = false;
        }
        if (state.activeVideo) restoreVideo(state.activeVideo);
        state.activeVideo = null;
      }
    }

    // If current video's parent card scrolled away, hand off cleanly while preserving Theater/Fullscreen
    if (state.activeVideo && isEnhanced()) {
      const parent = state.activeVideo.parentElement;
      if (!state.activeVideo.isConnected || !parent) {
        restoreVideo(state.activeVideo);
        state.activeVideo = null;
        if (!state.keepRotation) {
          state.angle = 0;
          state.cropBars = false;
        }
      } else {
        const pr = parent.getBoundingClientRect();
        const outOfView = pr.bottom < window.innerHeight * 0.25 || pr.top > window.innerHeight * 0.75;
        if (outOfView) {
          restoreVideo(state.activeVideo);
          state.activeVideo = null;
          if (!state.keepRotation) {
            state.angle = 0;
            state.cropBars = false;
          }
        }
      }
    }

    const best = findBestVideo();
    if (best && best === state.lastScrolledFromVideo && Date.now() < state.scrollNavigatingUntil) {
      return;
    }
    if (best !== state.activeVideo) {
      if (state.activeVideo && !isEnhanced()) {
        // Switching normally to a newly visible video
        state.activeVideo = best;
        if (best) bindVideoEvents(best);
      } else if (state.activeVideo && isEnhanced() && best) {
        // Hand off enhanced mode if a different video became clearly active
        restoreVideo(state.activeVideo);
        state.activeVideo = best;
        bindVideoEvents(best);
        if (!state.keepRotation) {
          state.angle = 0;
          state.cropBars = false;
        }
        setTimeout(applyTransform, 40);
        return;
      } else if (!state.activeVideo && best) {
        state.activeVideo = best;
        bindVideoEvents(best);
        if (isEnhanced()) {
          setTimeout(applyTransform, 60);
          return;
        }
      }
    }

    if (isEnhanced()) {
      // Keep HUD in top layer if Instagram opened modals/overlays
      if (state.activeVideo && !state.activeVideo.matches(':popover-open')) {
        applyTransform();
      }
    } else {
      positionQuickPill();
    }
  }

  // ---- Keyboard Shortcuts ----
  function isTypingTarget(target) {
    if (!target) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  window.addEventListener('keydown', (e) => {
    if (isTypingTarget(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const key = e.key.toLowerCase();
    if (key === 'q') {
      e.preventDefault();
      rotateBy(-90);
    } else if (key === 'e') {
      e.preventDefault();
      rotateBy(90);
    } else if (key === 'r') {
      e.preventDefault();
      smartCycleRotate();
    } else if (key === 't') {
      e.preventDefault();
      toggleTheater();
    } else if (key === 'z') {
      e.preventDefault();
      toggleCropBars();
    } else if (key === 'f') {
      e.preventDefault();
      state.fullscreen = !state.fullscreen;
      if (state.fullscreen && !isEnhanced()) state.theater = true;
      postIpc({ type: 'set_fullscreen', value: state.fullscreen });
      setTimeout(applyTransform, 80);
    } else if (key === 'p') {
      e.preventDefault();
      state.topmost = !state.topmost;
      if (pipBtn) pipBtn.classList.toggle('il-active', state.topmost);
      postIpc({ type: 'set_topmost', value: state.topmost });
      showToast(state.topmost ? 'Always on Top: ON' : 'Always on Top: OFF');
    } else if (key === '0' || key === 'escape') {
      if (isEnhanced()) {
        e.preventDefault();
        resetAll();
      }
    } else if (e.key === ' ' && isEnhanced()) {
      e.preventDefault();
      e.stopPropagation();
      togglePlay();
    } else if (e.key === 'ArrowDown' && isEnhanced()) {
      e.preventDefault();
      e.stopPropagation();
      scrollReel(1);
    } else if (e.key === 'ArrowUp' && isEnhanced()) {
      e.preventDefault();
      e.stopPropagation();
      scrollReel(-1);
    } else if (e.key === 'ArrowLeft' && isEnhanced() && state.activeVideo) {
      e.preventDefault();
      state.activeVideo.currentTime = Math.max(0, state.activeVideo.currentTime - 5);
      syncPlayerBar();
    } else if (e.key === 'ArrowRight' && isEnhanced() && state.activeVideo) {
      e.preventDefault();
      state.activeVideo.currentTime = Math.min(state.activeVideo.duration || 9999, state.activeVideo.currentTime + 5);
      syncPlayerBar();
    }
  }, true);

  // Allow mouse wheel scrolling even when Fullscreen / Theater / video overlay is active
  window.addEventListener('wheel', (e) => {
    if (!isEnhanced()) return;
    if (playerBar && playerBar.contains(e.target)) return;
    if (quickPill && quickPill.contains(e.target)) return;
    if (Math.abs(e.deltaY) < 4) return;

    const scroller = findScrollContainer(state.activeVideo);
    if (isReelsContext(scroller)) {
      e.preventDefault();
      const now = Date.now();
      if (now - state.lastWheelNavAt < 320) return;
      state.lastWheelNavAt = now;
      scrollReel(e.deltaY > 0 ? 1 : -1);
    } else if (scroller) {
      e.preventDefault();
      scroller.scrollBy({ top: e.deltaY, left: e.deltaX, behavior: 'auto' });
      setTimeout(checkActiveContext, 80);
    }
  }, { capture: true, passive: false });

  // Track hovered video
  document.addEventListener('pointerover', (e) => {
    const target = e.target;
    if (!target) return;
    if (target.tagName === 'VIDEO') {
      state.hoveredVideo = target;
      positionQuickPill();
    }
  }, true);

  window.addEventListener('resize', () => {
    if (isEnhanced()) applyTransform();
    else positionQuickPill();
  });

  document.addEventListener('scroll', () => {
    checkActiveContext();
  }, { capture: true, passive: true });

  // Bootstrap once DOM is ready and keep syncing lightly
  function start() {
    ensureUI();
    checkActiveContext();
    setInterval(checkActiveContext, 450);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
