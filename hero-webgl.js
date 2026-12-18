// Живая инженерная схема распределения электроэнергии для Hero Energy Control
// Строгая вертикальная привязка выше полосы принципов (никогда не налезает на текст),
// симметричная веерная геометрия 5 линий (C10→C40), плавный поток по дугам и чистые карточки узлов.

(() => {
  const canvas = document.getElementById('heroWebgl');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const heroSection = canvas.closest('.hero') || canvas.parentElement;
  const pillarsEl = heroSection ? heroSection.querySelector('.hero-pillars-strip') : null;

  let width = 0;
  let height = 0;
  let dpr = 1;
  let isVisible = true;
  let mouse = { x: -9999, y: -9999, active: false };
  let hoveredBranch = -1;
  let hoveredMaster = false;
  let ledBrightness = 1.0;

  // 5 линий строго по возрастанию номинала автомата и мощности
  const TARGETS = [
    {
      id: 'led',
      rating: 'C10',
      phase: 'L1',
      kw: 2.4,
      label: 'Свет и LED',
      sub: 'L1 · 220V / 24V',
      colorLight: '#ca8a04',
      colorDark: '#facc15',
      on: true
    },
    {
      id: 'pc',
      rating: 'C16',
      phase: 'L2',
      kw: 4.8,
      label: 'ПК и сервер',
      sub: 'L2 · ИБП и сеть',
      colorLight: '#1882e6',
      colorDark: '#38bdf8',
      on: true
    },
    {
      id: 'cold',
      rating: 'C25',
      phase: 'L3',
      kw: 8.5,
      label: 'Холод и климат',
      sub: 'L3 · Чиллер / Камеры',
      colorLight: '#0284c7',
      colorDark: '#22d3ee',
      on: true
    },
    {
      id: 'oven',
      rating: 'C32',
      phase: '3Ф',
      kw: 14.0,
      label: 'Печь и кухня',
      sub: '3Ф · Тепловая линия',
      colorLight: '#d97706',
      colorDark: '#f59e0b',
      on: true
    },
    {
      id: 'cnc',
      rating: 'C40',
      phase: '3Ф',
      kw: 18.5,
      label: 'Станок / КИПиА',
      sub: '3Ф · Силовой привод',
      colorLight: '#0d9488',
      colorDark: '#2dd4bf',
      on: true
    }
  ];

  let displayedKw = TARGETS.reduce((acc, t) => acc + (t.on ? t.kw : 0), 0);

  const pulses = [];
  TARGETS.forEach((_, idx) => {
    pulses.push({ branch: idx, t: idx * 0.19, speed: 0.145, boost: false });
    pulses.push({ branch: idx, t: (idx * 0.19 + 0.5) % 1, speed: 0.145, boost: false });
  });

  // Сглаживание углов 90° в плавную дугу Безье — импульс течёт без рывков
  const sampleRoundedPolyline = (pts, radius) => {
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const next = pts[i + 1];

      const v1x = prev.x - curr.x, v1y = prev.y - curr.y;
      const v2x = next.x - curr.x, v2y = next.y - curr.y;
      const len1 = Math.hypot(v1x, v1y);
      const len2 = Math.hypot(v2x, v2y);
      const r = Math.min(radius, len1 * 0.45, len2 * 0.45);

      if (r < 0.5) {
        out.push(curr);
        continue;
      }

      const p1 = { x: curr.x + (v1x / len1) * r, y: curr.y + (v1y / len1) * r };
      const p2 = { x: curr.x + (v2x / len2) * r, y: curr.y + (v2y / len2) * r };

      const steps = 10;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const inv = 1 - u;
        out.push({
          x: inv * inv * p1.x + 2 * inv * u * curr.x + u * u * p2.x,
          y: inv * inv * p1.y + 2 * inv * u * curr.y + u * u * p2.y
        });
      }
    }
    out.push(pts[pts.length - 1]);

    let totalLen = 0;
    const segs = [];
    for (let i = 0; i < out.length - 1; i++) {
      const dx = out[i + 1].x - out[i].x;
      const dy = out[i + 1].y - out[i].y;
      const len = Math.hypot(dx, dy);
      if (len > 0.001) {
        segs.push({ x1: out[i].x, y1: out[i].y, x2: out[i + 1].x, y2: out[i + 1].y, len, acc: totalLen });
        totalLen += len;
      }
    }
    return { smoothPts: out, segs, totalLen };
  };

  let cachedGeo = null;

  const buildGeometry = () => {
    const compact = width < 1060;
    const laptop = width >= 1060 && width < 1340;

    // Вычисляем реальную безопасную вертикальную зону: строго под шапкой и строго НАД полосой принципов!
    const topBound = 92;
    let bottomBound = height - 138;
    if (pillarsEl && heroSection) {
      const heroTop = heroSection.getBoundingClientRect().top;
      const pillarsTop = pillarsEl.getBoundingClientRect().top - heroTop;
      if (pillarsTop > topBound + 180) {
        bottomBound = pillarsTop - 28;
      }
    }
    const safeH = Math.max(240, bottomBound - topBound);
    const centerY = topBound + safeH * 0.5;

    const panelW = compact ? 148 : (laptop ? 174 : 196);
    const panelH = Math.min(safeH - 16, compact ? 240 : (laptop ? 276 : 298));

    // Располагаем щит и выровненную колонку карточек узлов в правой половине Hero
    const cardW = laptop ? 168 : 190;
    const cardH = Math.min(48, Math.floor((safeH - 36) / 5));
    const rightMargin = compact ? 24 : (laptop ? 24 : Math.max(36, (width - 1360) * 0.5 + 24));
    const cardX = width - rightMargin - cardW;

    const gapBetween = laptop ? 86 : 124;
    const panelX = compact
      ? width * 0.50
      : Math.max(laptop ? 565 : 640, cardX - gapBetween - panelW);
    const panelY = centerY - panelH * 0.5;

    const feederX = panelX + panelW * 0.5;
    const feederPts = [
      { x: feederX, y: 0 },
      { x: feederX, y: panelY }
    ];

    const masterRect = { x: panelX + 12, y: panelY + 12, w: panelW - 24, h: 46 };

    const firstRowY = panelY + 80;
    const lastRowY = panelY + panelH - 38;
    const rowStepY = (lastRowY - firstRowY) / (TARGETS.length - 1);

    // 5 карточек узлов распределены симметрично строго внутри [topBound .. bottomBound]
    const firstNodeY = topBound + cardH * 0.5 + 4;
    const lastNodeY = bottomBound - cardH * 0.5 - 4;
    const nodeStepY = (lastNodeY - firstNodeY) / (TARGETS.length - 1);

    const branches = TARGETS.map((target, i) => {
      const startX = panelX + panelW;
      const startY = firstRowY + i * rowStepY;

      const rowRect = {
        x: panelX + 12,
        y: startY - 13.5,
        w: panelW - 24,
        h: 27
      };

      const endY = firstNodeY + i * nodeStepY;
      const endX = cardX;
      const cardRect = {
        x: cardX,
        y: endY - cardH * 0.5,
        w: cardW,
        h: cardH
      };

      // Симметричный веер: средняя линия прямая, пары (0,4) и (1,3) с симметричными коленами
      const avail = Math.max(32, endX - startX);
      const symRatios = [0.30, 0.56, 0.50, 0.56, 0.30];
      const elbowX = startX + avail * symRatios[i];

      const rawPts = Math.abs(endY - startY) < 2
        ? [{ x: startX, y: startY }, { x: endX, y: endY }]
        : [
            { x: startX, y: startY },
            { x: elbowX, y: startY },
            { x: elbowX, y: endY },
            { x: endX, y: endY }
          ];

      const sampled = sampleRoundedPolyline(rawPts, 13);

      return {
        target,
        smoothPts: sampled.smoothPts,
        segs: sampled.segs,
        totalLen: sampled.totalLen,
        startX,
        startY,
        endX,
        endY,
        rowRect,
        cardRect
      };
    });

    return { compact, laptop, panelX, panelY, panelW, panelH, feederPts, masterRect, branches };
  };

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cachedGeo = buildGeometry();
  };

  window.addEventListener('resize', resize, { passive: true });
  // Пересчёт после загрузки шрифтов, чтобы позиция полосы принципов была 100% точной
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(resize);
  }
  resize();

  const hitTest = (x, y, geo) => {
    if (geo.compact) return { branch: -1, master: false };

    const mr = geo.masterRect;
    if (x >= mr.x && x <= mr.x + mr.w && y >= mr.y && y <= mr.y + mr.h) {
      return { branch: -1, master: true };
    }

    for (let i = 0; i < geo.branches.length; i++) {
      const br = geo.branches[i];
      const r = br.rowRect;
      const c = br.cardRect;
      if (x >= r.x - 4 && x <= r.x + r.w + 4 && y >= r.y - 2 && y <= r.y + r.h + 2) {
        return { branch: i, master: false };
      }
      if (x >= c.x - 4 && x <= c.x + c.w + 4 && y >= c.y - 2 && y <= c.y + c.h + 2) {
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

      const geo = cachedGeo || buildGeometry();
      const hit = hitTest(mouse.x, mouse.y, geo);

      if (hit.branch !== -1 && hit.branch !== hoveredBranch && TARGETS[hit.branch].on) {
        pulses.push({ branch: hit.branch, t: 0, speed: 0.32, boost: true });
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
      const geo = cachedGeo || buildGeometry();
      const hit = hitTest(cx, cy, geo);

      if (hit.master) {
        const anyOn = TARGETS.some((t) => t.on);
        TARGETS.forEach((t, idx) => {
          t.on = !anyOn;
          if (t.on) pulses.push({ branch: idx, t: 0, speed: 0.30, boost: true });
        });
      } else if (hit.branch !== -1) {
        const t = TARGETS[hit.branch];
        t.on = !t.on;
        if (t.on) {
          pulses.push({ branch: hit.branch, t: 0, speed: 0.32, boost: true });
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
    const segs = branch.segs;
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      if (dist <= seg.acc + seg.len || i === segs.length - 1) {
        const local = seg.len > 0 ? (dist - seg.acc) / seg.len : 0;
        return {
          x: seg.x1 + (seg.x2 - seg.x1) * local,
          y: seg.y1 + (seg.y2 - seg.y1) * local
        };
      }
    }
    return branch.smoothPts[0];
  };

  const smoothstep = (e0, e1, x) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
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

  const strokeSmoothPath = (pts) => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.stroke();
  };

  const drawTargetIcon = (type, cx, cy, color) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.65;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (type === 'led') {
      ctx.beginPath();
      ctx.arc(cx, cy - 1.2, 4.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 2.2, cy + 5.2);
      ctx.lineTo(cx + 2.2, cy + 5.2);
      ctx.moveTo(cx - 1.6, cy + 7.4);
      ctx.lineTo(cx + 1.6, cy + 7.4);
      ctx.stroke();
      for (let a = 0; a < 5; a++) {
        const ang = -Math.PI * 0.92 + (a * Math.PI * 0.84) / 4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * 6.4, cy - 1.2 + Math.sin(ang) * 6.4);
        ctx.lineTo(cx + Math.cos(ang) * 8.4, cy - 1.2 + Math.sin(ang) * 8.4);
        ctx.stroke();
      }
    } else if (type === 'pc') {
      roundRect(cx - 8.5, cy - 6.5, 17, 11, 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 3.5, cy + 7.5);
      ctx.lineTo(cx + 3.5, cy + 7.5);
      ctx.moveTo(cx, cy + 4.5);
      ctx.lineTo(cx, cy + 7.5);
      ctx.stroke();
    } else if (type === 'cold') {
      for (let a = 0; a < 3; a++) {
        const ang = (a * Math.PI) / 3;
        const dx = Math.cos(ang) * 7.6;
        const dy = Math.sin(ang) * 7.6;
        ctx.beginPath();
        ctx.moveTo(cx - dx, cy - dy);
        ctx.lineTo(cx + dx, cy + dy);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'oven') {
      roundRect(cx - 7.5, cy - 7.5, 15, 15, 2.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 7.5, cy - 2);
      ctx.lineTo(cx + 7.5, cy - 2);
      ctx.stroke();
      roundRect(cx - 4.5, cy + 1, 9, 4.5, 1);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx - 3.5, cy - 4.8, 0.9, 0, Math.PI * 2);
      ctx.arc(cx, cy - 4.8, 0.9, 0, Math.PI * 2);
      ctx.arc(cx + 3.5, cy - 4.8, 0.9, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'cnc') {
      ctx.beginPath();
      ctx.arc(cx, cy, 3.6, 0, Math.PI * 2);
      ctx.stroke();
      for (let a = 0; a < 8; a++) {
        const ang = (a * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * 5.4, cy + Math.sin(ang) * 5.4);
        ctx.lineTo(cx + Math.cos(ang) * 7.8, cy + Math.sin(ang) * 7.8);
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  // Современный, аккуратный щит (OLED + синусоида + C10..C40 + шины PE/N)
  const drawModernSwitchboard = (geo, isLight, tSec) => {
    const { panelX: x, panelY: y, panelW: w, panelH: h, masterRect } = geo;
    const anyOn = TARGETS.some((t) => t.on);

    ctx.save();

    ctx.shadowColor = isLight ? 'rgba(16, 54, 102, 0.12)' : 'rgba(0, 0, 0, 0.48)';
    ctx.shadowBlur = 30;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 12;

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

    if (ledBrightness > 0.05) {
      ctx.save();
      ctx.globalAlpha = ledBrightness * 0.9;
      const barGrad = ctx.createLinearGradient(x + 22, y, x + w - 22, y);
      barGrad.addColorStop(0, 'rgba(250, 204, 21, 0)');
      barGrad.addColorStop(0.5, isLight ? '#eab308' : '#fde047');
      barGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
      ctx.fillStyle = barGrad;
      roundRect(x + 22, y, w - 44, 3, 2);
      ctx.fill();
      ctx.restore();
    }

    // OLED-дисплей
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

    ctx.fillStyle = anyOn ? '#f1f5f9' : '#64748b';
    ctx.font = '700 10.5px "JetBrains Mono", monospace';
    ctx.fillText(anyOn ? '380V' : 'OFF', mr.x + 11, mr.y + 17);

    ctx.fillStyle = anyOn ? '#5cc0ff' : '#64748b';
    ctx.font = '700 10.5px "JetBrains Mono", monospace';
    ctx.fillText(`${displayedKw.toFixed(1)} кВт`, mr.x + 48, mr.y + 17);

    const ledX = mr.x + mr.w - 13;
    const ledY = mr.y + 13;
    if (anyOn) {
      const p = 0.65 + 0.35 * Math.sin(tSec * 2.4);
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

    // Плавная синусоида 50 Hz
    ctx.save();
    ctx.beginPath();
    const waveX0 = mr.x + 11;
    const waveW = mr.w - 22;
    const waveY = mr.y + 33;
    for (let px = 0; px <= waveW; px += 2) {
      const norm = px / waveW;
      const amp = anyOn ? 4.8 * Math.sin(norm * Math.PI) : 0.4;
      const sy = waveY + Math.sin(norm * Math.PI * 4 - tSec * 3.6) * amp;
      if (px === 0) ctx.moveTo(waveX0 + px, sy);
      else ctx.lineTo(waveX0 + px, sy);
    }
    ctx.strokeStyle = anyOn ? 'rgba(56, 189, 248, 0.85)' : 'rgba(100, 116, 139, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // 5 строк автоматов (C10..C40 по возрастанию)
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

      const swX = r.x + 7;
      const swY = r.y + 5.5;
      const swW = 26;
      const swH = 16;
      roundRect(swX, swY, swW, swH, 8);
      ctx.fillStyle = t.on ? accent : (isLight ? '#cbd5e1' : '#334155');
      ctx.fill();

      const knobCx = t.on ? swX + swW - 8 : swX + 8;
      ctx.beginPath();
      ctx.arc(knobCx, swY + 8, 5.4, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      ctx.fillStyle = t.on ? (isLight ? '#0b172a' : '#f1f5f9') : (isLight ? '#94a3b8' : '#64748b');
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.fillText(t.rating, r.x + 39, r.y + 17);

      ctx.fillStyle = t.on ? accent : (isLight ? '#94a3b8' : '#64748b');
      ctx.font = '700 9px "JetBrains Mono", monospace';
      ctx.fillText(t.phase, r.x + 67, r.y + 17);

      ctx.fillStyle = t.on ? (isLight ? '#5c728c' : '#8aa5c4') : (isLight ? '#94a3b8' : '#64748b');
      ctx.font = '600 9px "JetBrains Mono", monospace';
      const rightTxt = t.on ? `${t.kw.toFixed(1)} кВт` : 'OFF';
      ctx.fillText(rightTxt, r.x + r.w - (t.on ? 46 : 24), r.y + 17);

      ctx.fillStyle = t.on ? accent : (isLight ? '#cbd5e1' : '#475569');
      ctx.beginPath();
      ctx.arc(x + w, br.startY, 3.1, 0, Math.PI * 2);
      ctx.fill();
    });

    // Нижние индикаторы шин PE / N
    const footY = y + h - 13;
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(x + 19, footY - 3, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isLight ? '#5c728c' : '#8aa5c4';
    ctx.font = '700 8.5px "JetBrains Mono", monospace';
    ctx.fillText('PE', x + 26, footY);

    ctx.fillStyle = '#3b82f6';
    ctx.beginPath();
    ctx.arc(x + 49, footY - 3, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isLight ? '#5c728c' : '#8aa5c4';
    ctx.fillText('N', x + 56, footY);

    ctx.fillStyle = isLight ? '#7a90a8' : '#647d9c';
    ctx.font = '600 8.5px "JetBrains Mono", monospace';
    ctx.fillText('50 Hz · ГОСТ', x + w - 72, footY);

    ctx.restore();
  };

  // Аккуратные стеклянные карточки-узлы справа (все 5 идеально выровнены в один ровный столбец)
  const drawNodeCard = (br, isLight, isHot) => {
    const c = br.cardRect;
    const t = br.target;
    const isOn = t.on;
    const accent = isOn
      ? (isLight ? t.colorLight : t.colorDark)
      : (isLight ? '#94a3b8' : '#475569');

    ctx.save();

    // Мягкая тень карточки
    ctx.shadowColor = isHot
      ? (isLight ? 'rgba(24, 130, 230, 0.16)' : 'rgba(56, 189, 248, 0.22)')
      : (isLight ? 'rgba(16, 54, 102, 0.06)' : 'rgba(0, 0, 0, 0.28)');
    ctx.shadowBlur = isHot ? 18 : 12;
    ctx.shadowOffsetY = 4;

    roundRect(c.x, c.y, c.w, c.h, 12);
    ctx.fillStyle = isLight
      ? (isOn ? 'rgba(255, 255, 255, 0.92)' : 'rgba(241, 245, 249, 0.8)')
      : (isOn ? 'rgba(13, 30, 54, 0.88)' : 'rgba(10, 20, 34, 0.7)');
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.lineWidth = isHot ? 1.6 : 1.1;
    ctx.strokeStyle = isHot
      ? accent
      : (isOn
        ? (isLight ? 'rgba(16, 54, 102, 0.14)' : 'rgba(92, 192, 255, 0.22)')
        : (isLight ? 'rgba(100, 116, 139, 0.18)' : 'rgba(100, 116, 139, 0.16)'));
    ctx.stroke();

    // Клемма входа слева на карточке
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(c.x, br.endY, 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Круглая база под иконку
    const icX = c.x + 24;
    const icY = br.endY;
    ctx.beginPath();
    ctx.arc(icX, icY, 15, 0, Math.PI * 2);
    ctx.fillStyle = isOn
      ? (isLight ? 'rgba(24, 130, 230, 0.09)' : 'rgba(56, 189, 248, 0.12)')
      : (isLight ? 'rgba(148, 163, 184, 0.14)' : 'rgba(71, 85, 105, 0.2)');
    ctx.fill();

    drawTargetIcon(t.id, icX, icY, accent);

    // Подписи узла
    ctx.fillStyle = isOn ? (isLight ? '#0b172a' : '#f1f5f9') : (isLight ? '#94a3b8' : '#64748b');
    ctx.font = '700 11.5px "Manrope", sans-serif';
    ctx.fillText(t.label, c.x + 47, br.endY - 2);

    ctx.fillStyle = isOn ? (isLight ? '#5c728c' : '#8aa5c4') : (isLight ? '#94a3b8' : '#64748b');
    ctx.font = '600 9.2px "JetBrains Mono", monospace';
    ctx.fillText(isOn ? t.sub : 'Отключено', c.x + 47, br.endY + 12);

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

    const ledOn = TARGETS[0].on;
    ledBrightness += ((ledOn ? 1.0 : 0.0) - ledBrightness) * Math.min(1, dt * 5.0);

    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const geo = cachedGeo || buildGeometry();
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

    if (ledBrightness > 0.01) {
      const ledNode = geo.branches[0];
      const lx = ledNode ? ledNode.cardRect.x + 40 : width * 0.8;
      const ly = ledNode ? ledNode.endY + 30 : height * 0.25;
      const ledGlow = ctx.createRadialGradient(lx, ly, 16, lx, ly, Math.max(width * 0.30, 300));
      ledGlow.addColorStop(0, `rgba(250, 204, 21, ${(isLight ? 0.12 : 0.14) * ledBrightness})`);
      ledGlow.addColorStop(0.5, `rgba(56, 189, 248, ${(isLight ? 0.05 : 0.08) * ledBrightness})`);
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
      ctx.globalAlpha = isLight ? 0.12 : 0.16;
    }

    // 2. Вводная силовая линия сверху в щит
    ctx.strokeStyle = isLight ? 'rgba(15, 111, 209, 0.24)' : 'rgba(92, 192, 255, 0.26)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(geo.feederPts[0].x, geo.feederPts[0].y);
    ctx.lineTo(geo.feederPts[1].x, geo.feederPts[1].y);
    ctx.stroke();

    if (!prefersReduced && anyOn) {
      const ft = (tSec * 0.32) % 1;
      const fy = geo.feederPts[0].y + (geo.feederPts[1].y - geo.feederPts[0].y) * ft;
      const fx = geo.feederPts[0].x;
      const fGrad = ctx.createLinearGradient(fx, fy - 36, fx, fy + 4);
      fGrad.addColorStop(0, 'rgba(24, 130, 230, 0)');
      fGrad.addColorStop(1, isLight ? '#1882e6' : '#5cc0ff');
      ctx.strokeStyle = fGrad;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(fx, Math.max(0, fy - 36));
      ctx.lineTo(fx, fy);
      ctx.stroke();
    }

    // 3. Симметричные сглаженные трассы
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
          : (isLight ? 'rgba(22, 68, 122, 0.19)' : 'rgba(92, 192, 255, 0.22)');
        ctx.lineWidth = isHot ? 2.3 : 1.7;
      }
      strokeSmoothPath(br.smoothPts);
      ctx.restore();
    });

    // 4. Шелковистый плавный поток энергии строго по дугам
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
        const tailLen = p.boost ? 0.18 : 0.14;
        const edgeFade = smoothstep(0.0, 0.08, p.t) * (1.0 - smoothstep(0.90, 1.0, p.t));
        const baseAlpha = (geo.compact ? 0.22 : (p.boost ? 0.92 : 0.72)) * edgeFade;

        if (baseAlpha <= 0.01) continue;

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const steps = 20;
        for (let s = 0; s < steps; s++) {
          const u1 = s / steps;
          const u2 = (s + 1) / steps;
          const tA = Math.max(0, p.t - tailLen * u1);
          const tB = Math.max(0, p.t - tailLen * u2);
          if (tA <= 0.0001) break;
          const ptA = pointOnBranch(br, tA);
          const ptB = pointOnBranch(br, tB);
          const falloff = Math.pow(1 - u1, 1.7);
          ctx.strokeStyle = accent;
          ctx.globalAlpha = falloff * baseAlpha;
          ctx.lineWidth = (p.boost ? 3.2 : 2.5) * (0.55 + 0.45 * (1 - u1));
          ctx.beginPath();
          ctx.moveTo(ptA.x, ptA.y);
          ctx.lineTo(ptB.x, ptB.y);
          ctx.stroke();
        }

        const head = pointOnBranch(br, p.t);
        const glowR = p.boost ? 12 : 8.5;
        const glow = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, glowR);
        glow.addColorStop(0, accent);
        glow.addColorStop(1, 'rgba(24, 130, 230, 0)');
        ctx.globalAlpha = baseAlpha * 0.85;
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(head.x, head.y, glowR, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = baseAlpha;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(head.x, head.y, 1.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 5. Современный щит
    drawModernSwitchboard(geo, isLight, tSec);

    // 6. 5 ровных карточек-узлов потребителей справа
    if (!geo.compact) {
      geo.branches.forEach((br, idx) => {
        drawNodeCard(br, isLight, hoveredBranch === idx);
      });
    }

    ctx.restore();

    const fade = ctx.createLinearGradient(0, height - 56, 0, height);
    fade.addColorStop(0, isLight ? 'rgba(244, 247, 251, 0)' : 'rgba(6, 14, 26, 0)');
    fade.addColorStop(1, isLight ? 'rgba(244, 247, 251, 0.96)' : 'rgba(6, 14, 26, 0.96)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, height - 56, width, 56);
  };

  requestAnimationFrame(draw);
})();
