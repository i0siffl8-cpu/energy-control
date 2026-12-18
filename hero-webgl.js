// Живая инженерная схема распределения электроэнергии для Hero Energy Control (улучшенный 2-й вариант)
// Чистые ортогональные трассы с импульсами тока + современный, эстетичный щит с живой синусоидой 50Hz,
// шинами PE/N, кликабельными линиями L1/L2/L3 и 5 чистыми узлами потребителей.

(() => {
  const canvas = document.getElementById('heroWebgl');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const heroSection = canvas.closest('.hero') || canvas.parentElement;

  let width = 0;
  let height = 0;
  let dpr = 1;
  let isVisible = true;
  let mouse = { x: -9999, y: -9999, active: false };
  let hoveredBranch = -1;
  let hoveredMaster = false;
  let ledBrightness = 1.0;

  const TARGETS = [
    {
      id: 'pc',
      phase: 'L1',
      kw: 6.5,
      label: 'ПК И СЕРВЕР',
      sub: 'L1 · ИБП 220V',
      colorLight: '#1882e6',
      colorDark: '#38bdf8',
      on: true
    },
    {
      id: 'oven',
      phase: 'L2',
      kw: 14.0,
      label: 'ПЕЧЬ И КУХНЯ',
      sub: 'L2 · 380V Силовая',
      colorLight: '#d97706',
      colorDark: '#f59e0b',
      on: true
    },
    {
      id: 'cold',
      phase: 'L3',
      kw: 9.8,
      label: 'ХОЛОД И КЛИМАТ',
      sub: 'L3 · Чиллер / Камера',
      colorLight: '#0284c7',
      colorDark: '#22d3ee',
      on: true
    },
    {
      id: 'cnc',
      phase: '3Ф',
      kw: 12.4,
      label: 'СТАНОК / КИПиА',
      sub: '3Ф · Автоматика',
      colorLight: '#0d9488',
      colorDark: '#2dd4bf',
      on: true
    },
    {
      id: 'led',
      phase: 'L1',
      kw: 2.4,
      label: 'LED ОСВЕЩЕНИЕ',
      sub: '24V · Свет зала',
      colorLight: '#ca8a04',
      colorDark: '#facc15',
      on: true
    }
  ];

  let displayedKw = TARGETS.reduce((acc, t) => acc + (t.on ? t.kw : 0), 0);

  const pulses = [];
  TARGETS.forEach((_, idx) => {
    pulses.push({ branch: idx, t: idx * 0.2, speed: 0.22 + idx * 0.012, boost: false });
    pulses.push({ branch: idx, t: (idx * 0.2 + 0.5) % 1, speed: 0.22 + idx * 0.012, boost: false });
  });

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  window.addEventListener('resize', resize, { passive: true });
  resize();

  const buildGeometry = () => {
    const compact = width < 1040;
    const panelW = compact ? 138 : 178;
    const panelH = compact ? 236 : 292;
    const panelX = compact ? width * 0.50 : Math.max(width * 0.545, width - 610);
    const panelY = height * 0.49 - panelH * 0.5;

    // 3 тонкие фазные жилы ввода сверху в щит
    const feederX = panelX + panelW * 0.5;
    const feederPts = [
      { x: feederX, y: 0 },
      { x: feederX, y: panelY }
    ];

    // Верхняя OLED-панель (кликабельна: вкл/выкл все линии)
    const masterRect = { x: panelX + 14, y: panelY + 14, w: panelW - 28, h: 48 };

    const firstRowY = panelY + 84;
    const lastRowY = panelY + panelH - 42;
    const stepY = (lastRowY - firstRowY) / (TARGETS.length - 1);

    const branches = TARGETS.map((target, i) => {
      const startX = panelX + panelW;
      const startY = firstRowY + i * stepY;

      const rowRect = {
        x: panelX + 14,
        y: startY - 14,
        w: panelW - 28,
        h: 28
      };

      const endX = compact ? width - 42 : Math.min(width - 172, panelX + panelW + 238 + (i % 2 === 1 ? 20 : 0));
      const endY = height * (0.14 + i * 0.178);

      const elbowOffsets = [32, 54, 72, 48, 28];
      const elbowX = startX + elbowOffsets[i];

      const pts = [
        { x: startX, y: startY },
        { x: elbowX, y: startY },
        { x: elbowX, y: endY },
        { x: endX - 21, y: endY }
      ];

      let totalLen = 0;
      const segs = [];
      for (let s = 0; s < pts.length - 1; s++) {
        const dx = pts[s + 1].x - pts[s].x;
        const dy = pts[s + 1].y - pts[s].y;
        const len = Math.hypot(dx, dy);
        segs.push({ x1: pts[s].x, y1: pts[s].y, x2: pts[s + 1].x, y2: pts[s + 1].y, len, acc: totalLen });
        totalLen += len;
      }

      return { target, pts, segs, totalLen, startX, startY, endX, endY, rowRect };
    });

    return { compact, panelX, panelY, panelW, panelH, feederPts, masterRect, branches };
  };

  const hitTest = (x, y, geo) => {
    if (geo.compact) return { branch: -1, master: false };

    const mr = geo.masterRect;
    if (x >= mr.x && x <= mr.x + mr.w && y >= mr.y && y <= mr.y + mr.h) {
      return { branch: -1, master: true };
    }

    for (let i = 0; i < geo.branches.length; i++) {
      const br = geo.branches[i];
      const r = br.rowRect;
      if (x >= r.x - 4 && x <= r.x + r.w + 4 && y >= r.y - 2 && y <= r.y + r.h + 2) {
        return { branch: i, master: false };
      }
      if (x >= br.endX - 26 && x <= br.endX + 155 && Math.abs(y - br.endY) <= 24) {
        return { branch: i, master: false };
      }
    }
    return { branch: -1, master: false };
  };

  if (heroSection) {
    heroSection.addEventListener('mousemove', (e) => {
      const rect = heroSection.getBoundingClientRect();
      mouse.x = e.clientX - rect.left;
      mouse.y = e.clientY - rect.top;
      mouse.active = true;

      const geo = buildGeometry();
      const hit = hitTest(mouse.x, mouse.y, geo);

      if (hit.branch !== -1 && hit.branch !== hoveredBranch && TARGETS[hit.branch].on) {
        pulses.push({ branch: hit.branch, t: 0, speed: 0.56, boost: true });
      }
      hoveredBranch = hit.branch;
      hoveredMaster = hit.master;

      const overInteractive = hit.branch !== -1 || hit.master;
      if (e.target === heroSection || e.target === canvas || e.target.classList.contains('container')) {
        heroSection.style.cursor = overInteractive ? 'pointer' : '';
      } else {
        heroSection.style.cursor = '';
      }
    }, { passive: true });

    heroSection.addEventListener('mouseleave', () => {
      mouse.active = false;
      hoveredBranch = -1;
      hoveredMaster = false;
      heroSection.style.cursor = '';
    }, { passive: true });

    heroSection.addEventListener('click', (e) => {
      if (e.target.closest('a, button')) return;
      const rect = heroSection.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const geo = buildGeometry();
      const hit = hitTest(cx, cy, geo);

      if (hit.master) {
        const anyOn = TARGETS.some((t) => t.on);
        TARGETS.forEach((t, idx) => {
          t.on = !anyOn;
          if (t.on) pulses.push({ branch: idx, t: 0, speed: 0.52, boost: true });
        });
      } else if (hit.branch !== -1) {
        const t = TARGETS[hit.branch];
        t.on = !t.on;
        if (t.on) {
          pulses.push({ branch: hit.branch, t: 0, speed: 0.58, boost: true });
        }
      }
    });

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      }, { threshold: 0.02 });
      io.observe(heroSection);
    }
  }

  const pointOnBranch = (branch, t) => {
    const dist = Math.max(0, Math.min(1, t)) * branch.totalLen;
    for (let i = 0; i < branch.segs.length; i++) {
      const seg = branch.segs[i];
      if (dist <= seg.acc + seg.len || i === branch.segs.length - 1) {
        const local = seg.len > 0 ? (dist - seg.acc) / seg.len : 0;
        return {
          x: seg.x1 + (seg.x2 - seg.x1) * local,
          y: seg.y1 + (seg.y2 - seg.y1) * local
        };
      }
    }
    return branch.pts[0];
  };

  const roundRect = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };

  const strokeRoundedPath = (pts, radius) => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      ctx.arcTo(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, radius);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.stroke();
  };

  // Чистые минималистичные иконки узлов (2-й вариант)
  const drawTargetIcon = (type, cx, cy, color) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.75;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (type === 'pc') {
      roundRect(cx - 9.5, cy - 7.5, 19, 12.5, 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 4, cy + 8.5);
      ctx.lineTo(cx + 4, cy + 8.5);
      ctx.moveTo(cx, cy + 5);
      ctx.lineTo(cx, cy + 8.5);
      ctx.stroke();
    } else if (type === 'oven') {
      roundRect(cx - 8.5, cy - 8.5, 17, 17, 2.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 8.5, cy - 2.5);
      ctx.lineTo(cx + 8.5, cy - 2.5);
      ctx.stroke();
      roundRect(cx - 5, cy + 1, 10, 5, 1);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx - 4, cy - 5.5, 1, 0, Math.PI * 2);
      ctx.arc(cx, cy - 5.5, 1, 0, Math.PI * 2);
      ctx.arc(cx + 4, cy - 5.5, 1, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'cold') {
      for (let a = 0; a < 3; a++) {
        const ang = (a * Math.PI) / 3;
        const dx = Math.cos(ang) * 8.5;
        const dy = Math.sin(ang) * 8.5;
        ctx.beginPath();
        ctx.moveTo(cx - dx, cy - dy);
        ctx.lineTo(cx + dx, cy + dy);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, 2.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'cnc') {
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.stroke();
      for (let a = 0; a < 8; a++) {
        const ang = (a * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * 6, cy + Math.sin(ang) * 6);
        ctx.lineTo(cx + Math.cos(ang) * 8.8, cy + Math.sin(ang) * 8.8);
        ctx.stroke();
      }
    } else if (type === 'led') {
      ctx.beginPath();
      ctx.arc(cx, cy - 1.5, 4.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 2.5, cy + 6);
      ctx.lineTo(cx + 2.5, cy + 6);
      ctx.moveTo(cx - 1.8, cy + 8.5);
      ctx.lineTo(cx + 1.8, cy + 8.5);
      ctx.stroke();
      for (let a = 0; a < 5; a++) {
        const ang = -Math.PI * 0.92 + (a * Math.PI * 0.84) / 4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * 7.2, cy - 1.5 + Math.sin(ang) * 7.2);
        ctx.lineTo(cx + Math.cos(ang) * 9.6, cy - 1.5 + Math.sin(ang) * 9.6);
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  // Симпатичный, чистый, современный щит (в единой премиальной эстетике сайта)
  const drawModernSwitchboard = (geo, isLight, tSec) => {
    const { panelX: x, panelY: y, panelW: w, panelH: h, masterRect } = geo;
    const anyOn = TARGETS.some((t) => t.on);

    ctx.save();

    // Воздушная мягкая тень корпуса
    ctx.shadowColor = isLight ? 'rgba(16, 54, 102, 0.13)' : 'rgba(0, 0, 0, 0.48)';
    ctx.shadowBlur = 32;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 14;

    // Основной гладкий корпус со скруглением 16px
    const bodyGrad = ctx.createLinearGradient(x, y, x, y + h);
    if (isLight) {
      bodyGrad.addColorStop(0, '#ffffff');
      bodyGrad.addColorStop(1, '#f3f7fc');
    } else {
      bodyGrad.addColorStop(0, '#132846');
      bodyGrad.addColorStop(1, '#0b192e');
    }
    roundRect(x, y, w, h, 16);
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = isLight ? 'rgba(24, 110, 200, 0.22)' : 'rgba(92, 192, 255, 0.32)';
    ctx.stroke();

    // Тонкая верхняя акцентная полоска (подсвечивается от LED-линии)
    if (ledBrightness > 0.05) {
      ctx.save();
      ctx.globalAlpha = ledBrightness * 0.85;
      const barGrad = ctx.createLinearGradient(x + 22, y, x + w - 22, y);
      barGrad.addColorStop(0, 'rgba(24, 130, 230, 0)');
      barGrad.addColorStop(0.5, isLight ? '#1882e6' : '#5cc0ff');
      barGrad.addColorStop(1, 'rgba(24, 130, 230, 0)');
      ctx.fillStyle = barGrad;
      roundRect(x + 22, y, w - 44, 3, 2);
      ctx.fill();
      ctx.restore();
    }

    // Верхний OLED-дисплей телеметрии (380V + кВт + живая синусоида 50Hz)
    const mr = masterRect;
    const oledGrad = ctx.createLinearGradient(mr.x, mr.y, mr.x, mr.y + mr.h);
    oledGrad.addColorStop(0, '#0a182b');
    oledGrad.addColorStop(1, '#071120');
    roundRect(mr.x, mr.y, mr.w, mr.h, 10);
    ctx.fillStyle = oledGrad;
    ctx.fill();
    ctx.lineWidth = hoveredMaster ? 1.5 : 1;
    ctx.strokeStyle = hoveredMaster ? '#38bdf8' : 'rgba(92, 192, 255, 0.24)';
    ctx.stroke();

    // Строка 1 на OLED: 380V и кВт + зелёный диод
    ctx.fillStyle = anyOn ? '#f1f5f9' : '#64748b';
    ctx.font = '700 10.5px "JetBrains Mono", monospace';
    ctx.fillText(anyOn ? '380V' : 'OFF', mr.x + 11, mr.y + 18);

    ctx.fillStyle = anyOn ? '#5cc0ff' : '#64748b';
    ctx.font = '700 10.5px "JetBrains Mono", monospace';
    ctx.fillText(`${displayedKw.toFixed(1)} кВт`, mr.x + 50, mr.y + 18);

    const ledX = mr.x + mr.w - 13;
    const ledY = mr.y + 14;
    if (anyOn) {
      const p = 0.65 + 0.35 * Math.sin(tSec * 2.6);
      const g = ctx.createRadialGradient(ledX, ledY, 0, ledX, ledY, 7);
      g.addColorStop(0, `rgba(34, 211, 102, ${p})`);
      g.addColorStop(1, 'rgba(34, 211, 102, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(ledX, ledY, 7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = anyOn ? '#4ade80' : '#ef4444';
    ctx.beginPath();
    ctx.arc(ledX, ledY, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Строка 2 на OLED: плавная живая синусоида 50 Hz
    ctx.save();
    ctx.beginPath();
    const waveX0 = mr.x + 11;
    const waveW = mr.w - 22;
    const waveY = mr.y + 34;
    for (let px = 0; px <= waveW; px += 2) {
      const norm = px / waveW;
      const amp = anyOn ? 5.2 * Math.sin(norm * Math.PI) : 0.4;
      const sy = waveY + Math.sin(norm * Math.PI * 4 - tSec * 4.5) * amp;
      if (px === 0) ctx.moveTo(waveX0 + px, sy);
      else ctx.lineTo(waveX0 + px, sy);
    }
    ctx.strokeStyle = anyOn ? 'rgba(56, 189, 248, 0.85)' : 'rgba(100, 116, 139, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // 5 аккуратных современных модулей-линий (кликабельные переключатели L1 / L2 / L3)
    geo.branches.forEach((br, i) => {
      const r = br.rowRect;
      const t = br.target;
      const isHot = hoveredBranch === i;
      const accent = isLight ? t.colorLight : t.colorDark;

      roundRect(r.x, r.y, r.w, r.h, 8);
      ctx.fillStyle = isLight
        ? (isHot ? '#edf5ff' : (t.on ? '#ffffff' : '#f1f5f9'))
        : (isHot ? 'rgba(24, 130, 230, 0.2)' : (t.on ? 'rgba(19, 43, 77, 0.72)' : 'rgba(11, 22, 38, 0.55)'));
      ctx.fill();
      ctx.lineWidth = isHot ? 1.4 : 1;
      ctx.strokeStyle = isHot
        ? accent
        : (isLight ? 'rgba(16, 54, 102, 0.12)' : 'rgba(92, 192, 255, 0.16)');
      ctx.stroke();

      // Современный плавный iOS/hardware тумблер слева
      const swX = r.x + 8;
      const swY = r.y + 6;
      const swW = 28;
      const swH = 16;
      roundRect(swX, swY, swW, swH, 8);
      ctx.fillStyle = t.on ? accent : (isLight ? '#cbd5e1' : '#334155');
      ctx.fill();

      const knobCx = t.on ? swX + swW - 8 : swX + 8;
      ctx.beginPath();
      ctx.arc(knobCx, swY + 8, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      // Подпись фазы (L1 / L2 / L3 / 3Ф) и мощность
      ctx.fillStyle = t.on ? (isLight ? '#0b172a' : '#f1f5f9') : (isLight ? '#94a3b8' : '#64748b');
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.fillText(t.phase, r.x + 44, r.y + 17.5);

      ctx.fillStyle = t.on ? (isLight ? '#5c728c' : '#8aa5c4') : (isLight ? '#94a3b8' : '#64748b');
      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      const rightTxt = t.on ? `${t.kw.toFixed(1)} кВт` : 'OFF';
      ctx.fillText(rightTxt, r.x + r.w - (t.on ? 48 : 26), r.y + 17.5);

      // Клемма выхода кабеля справа на корпусе щита
      ctx.fillStyle = t.on ? accent : (isLight ? '#cbd5e1' : '#475569');
      ctx.beginPath();
      ctx.arc(x + w, br.startY, 3.2, 0, Math.PI * 2);
      ctx.fill();
    });

    // Нижняя аккуратная полоска шин PE (зелёная) и N (синяя)
    const footY = y + h - 14;
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(x + 20, footY - 3, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isLight ? '#5c728c' : '#8aa5c4';
    ctx.font = '700 8.5px "JetBrains Mono", monospace';
    ctx.fillText('PE', x + 27, footY);

    ctx.fillStyle = '#3b82f6';
    ctx.beginPath();
    ctx.arc(x + 52, footY - 3, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isLight ? '#5c728c' : '#8aa5c4';
    ctx.fillText('N', x + 59, footY);

    ctx.fillStyle = isLight ? '#7a90a8' : '#647d9c';
    ctx.font = '600 8.5px "JetBrains Mono", monospace';
    ctx.fillText('50 Hz · ГОСТ', x + w - 74, footY);

    ctx.restore();
  };

  canvas.classList.add('ready');
  let lastNow = performance.now();

  const draw = (now) => {
    requestAnimationFrame(draw);
    if (!isVisible || document.hidden) {
      lastNow = now;
      return;
    }

    const dt = Math.min(0.05, (now - lastNow) / 1000);
    lastNow = now;
    const tSec = now * 0.001;

    const targetKw = TARGETS.reduce((acc, t) => acc + (t.on ? t.kw : 0), 0);
    displayedKw += (targetKw - displayedKw) * Math.min(1, dt * 8);

    const ledOn = TARGETS[4].on;
    ledBrightness += ((ledOn ? 1.0 : 0.0) - ledBrightness) * Math.min(1, dt * 5.5);

    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const geo = buildGeometry();
    const anyOn = TARGETS.some((t) => t.on);

    // 1. Фон Hero + чертёжная сетка
    ctx.clearRect(0, 0, width, height);
    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    if (isLight) {
      bgGrad.addColorStop(0, '#f6f9fd');
      bgGrad.addColorStop(0.55, '#eff5fc');
      bgGrad.addColorStop(1, '#e8f1fb');
    } else {
      bgGrad.addColorStop(0, '#060e1a');
      bgGrad.addColorStop(0.6, '#09172b');
      bgGrad.addColorStop(1, '#0b1d36');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Деликатное LED-свечение от 5-й линии
    if (ledBrightness > 0.01) {
      const ledNode = geo.branches[4];
      const lx = ledNode ? ledNode.endX - 40 : width * 0.8;
      const ly = height * 0.5;
      const ledGlow = ctx.createRadialGradient(lx, ly, 20, lx, ly, Math.max(width * 0.34, 340));
      ledGlow.addColorStop(0, `rgba(250, 204, 21, ${(isLight ? 0.13 : 0.15) * ledBrightness})`);
      ledGlow.addColorStop(0.45, `rgba(56, 189, 248, ${(isLight ? 0.06 : 0.09) * ledBrightness})`);
      ledGlow.addColorStop(1, 'rgba(250, 204, 21, 0)');
      ctx.fillStyle = ledGlow;
      ctx.fillRect(0, 0, width, height);
    }

    const step = 44;
    ctx.strokeStyle = isLight ? 'rgba(24, 110, 200, 0.055)' : 'rgba(56, 152, 245, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < width; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = 0; y < height; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();

    ctx.save();
    if (geo.compact) {
      ctx.globalAlpha = isLight ? 0.22 : 0.26;
    }

    // 2. Вводная силовая линия сверху в щит
    ctx.strokeStyle = isLight ? 'rgba(15, 111, 209, 0.26)' : 'rgba(92, 192, 255, 0.28)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(geo.feederPts[0].x, geo.feederPts[0].y);
    ctx.lineTo(geo.feederPts[1].x, geo.feederPts[1].y);
    ctx.stroke();

    if (!prefersReduced && anyOn) {
      const ft = (tSec * 0.44) % 1;
      const fy = geo.feederPts[0].y + (geo.feederPts[1].y - geo.feederPts[0].y) * ft;
      const fx = geo.feederPts[0].x;
      const fGrad = ctx.createLinearGradient(fx, fy - 28, fx, fy + 4);
      fGrad.addColorStop(0, 'rgba(24, 130, 230, 0)');
      fGrad.addColorStop(1, isLight ? '#1882e6' : '#5cc0ff');
      ctx.strokeStyle = fGrad;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(fx, Math.max(0, fy - 28));
      ctx.lineTo(fx, fy);
      ctx.stroke();
    }

    // 3. Чистые ортогональные кабельные трассы
    geo.branches.forEach((br, idx) => {
      const isHot = hoveredBranch === idx;
      const isOn = br.target.on;
      const accent = isLight ? br.target.colorLight : br.target.colorDark;

      ctx.save();
      if (!isOn) {
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = isLight ? 'rgba(100, 116, 139, 0.22)' : 'rgba(100, 116, 139, 0.24)';
        ctx.lineWidth = 1.4;
      } else {
        ctx.strokeStyle = isHot
          ? accent
          : (isLight ? 'rgba(22, 68, 122, 0.20)' : 'rgba(92, 192, 255, 0.24)');
        ctx.lineWidth = isHot ? 2.4 : 1.75;
      }
      strokeRoundedPath(br.pts, 12);
      ctx.restore();
    });

    // 4. Бегущие импульсы тока
    if (!prefersReduced) {
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i];
        const br = geo.branches[p.branch];
        if (!br || !br.target.on) {
          if (p.boost) pulses.splice(i, 1);
          continue;
        }

        p.t += p.speed * dt;
        if (p.t > 1) {
          if (p.boost) {
            pulses.splice(i, 1);
            continue;
          }
          p.t -= 1;
        }

        const accent = isLight ? br.target.colorLight : br.target.colorDark;
        const tailLen = p.boost ? 0.14 : 0.095;

        ctx.save();
        ctx.lineCap = 'round';
        for (let s = 0; s < 8; s++) {
          const tA = Math.max(0, p.t - tailLen * (s / 8));
          const tB = Math.max(0, p.t - tailLen * ((s + 1) / 8));
          const ptA = pointOnBranch(br, tA);
          const ptB = pointOnBranch(br, tB);
          ctx.strokeStyle = accent;
          ctx.globalAlpha = (1 - s / 8) * (geo.compact ? 0.26 : (p.boost ? 0.96 : 0.8));
          ctx.lineWidth = p.boost ? 3.4 : 2.5;
          ctx.beginPath();
          ctx.moveTo(ptA.x, ptA.y);
          ctx.lineTo(ptB.x, ptB.y);
          ctx.stroke();
        }

        const head = pointOnBranch(br, p.t);
        const glow = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, p.boost ? 14 : 10);
        glow.addColorStop(0, accent);
        glow.addColorStop(1, 'rgba(24, 130, 230, 0)');
        ctx.globalAlpha = geo.compact ? 0.24 : 0.8;
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(head.x, head.y, p.boost ? 14 : 10, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = geo.compact ? 0.35 : 1;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(head.x, head.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 5. Современный симпатичный щит
    drawModernSwitchboard(geo, isLight, tSec);

    // 6. 5 чистых круглых узлов потребителей
    geo.branches.forEach((br, idx) => {
      const isHot = hoveredBranch === idx;
      const isOn = br.target.on;
      const accent = isOn
        ? (isLight ? br.target.colorLight : br.target.colorDark)
        : (isLight ? '#94a3b8' : '#475569');
      const r = 20;

      ctx.save();

      if (br.target.id === 'led' && ledBrightness > 0.05) {
        const lGlow = ctx.createRadialGradient(br.endX, br.endY, 6, br.endX, br.endY, 34);
        lGlow.addColorStop(0, `rgba(250, 204, 21, ${0.34 * ledBrightness})`);
        lGlow.addColorStop(1, 'rgba(250, 204, 21, 0)');
        ctx.fillStyle = lGlow;
        ctx.beginPath();
        ctx.arc(br.endX, br.endY, 34, 0, Math.PI * 2);
        ctx.fill();
      }

      if (isHot) {
        ctx.strokeStyle = accent;
        ctx.globalAlpha = 0.26;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(br.endX, br.endY, r + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      ctx.beginPath();
      ctx.arc(br.endX, br.endY, r, 0, Math.PI * 2);
      ctx.fillStyle = isLight
        ? (isOn ? '#ffffff' : '#eef2f6')
        : (isOn ? '#0d203b' : '#0a1422');
      ctx.fill();
      ctx.lineWidth = isHot ? 2 : 1.5;
      ctx.strokeStyle = isHot
        ? accent
        : (isOn
          ? (isLight ? 'rgba(16, 54, 102, 0.22)' : 'rgba(92, 192, 255, 0.34)')
          : (isLight ? 'rgba(100, 116, 139, 0.24)' : 'rgba(100, 116, 139, 0.22)'));
      ctx.stroke();

      drawTargetIcon(br.target.id, br.endX, br.endY, accent);

      if (!geo.compact) {
        ctx.fillStyle = isOn ? (isLight ? '#0b172a' : '#f1f5f9') : (isLight ? '#94a3b8' : '#64748b');
        ctx.font = '700 10.5px "Manrope", sans-serif';
        ctx.fillText(br.target.label, br.endX + r + 11, br.endY - 2);

        ctx.fillStyle = isOn ? (isLight ? '#5c728c' : '#8aa5c4') : (isLight ? '#94a3b8' : '#64748b');
        ctx.font = '600 9.5px "JetBrains Mono", monospace';
        ctx.fillText(isOn ? br.target.sub : 'ЛИНИЯ ОБЕСТОЧЕНА', br.endX + r + 11, br.endY + 12);
      }

      ctx.restore();
    });

    ctx.restore();

    const fade = ctx.createLinearGradient(0, height - 56, 0, height);
    fade.addColorStop(0, isLight ? 'rgba(244, 247, 251, 0)' : 'rgba(6, 14, 26, 0)');
    fade.addColorStop(1, isLight ? 'rgba(244, 247, 251, 0.96)' : 'rgba(6, 14, 26, 0.96)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, height - 56, width, 56);
  };

  requestAnimationFrame(draw);
})();
