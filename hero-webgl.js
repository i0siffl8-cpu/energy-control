// Живая инженерная схема распределения электроэнергии для Hero Energy Control
// Адаптивная архитектура:
// - Десктоп (> 1060px): горизонтальный поток справа от текста, строго выше полосы принципов.
// - Mobile-first (<= 1060px): отдельный чёткий интерактивный блок под кнопками —
//   компактный щит сверху (OLED + 5 кликабельных модулей C10..C40) → плавные вертикальные линии тока → 5 узлов снизу.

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
      shortLabel: 'Свет',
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
      shortLabel: 'ПК',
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
      shortLabel: 'Холод',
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
      shortLabel: 'Печь',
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
      shortLabel: 'Станок',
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

  // Сглаживание углов 90° в плавную дугу Безье — поток течёт без рывков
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
    const isMobile = window.innerWidth <= 1060;

    // ==================== MOBILE-FIRST ВЕРТИКАЛЬНАЯ СХЕМА (<= 1060px) ====================
    if (isMobile) {
      const padX = Math.max(12, Math.min(28, width * 0.04));
      const panelW = Math.min(width - padX * 2, 520);
      const panelH = 148;
      const panelX = (width - panelW) * 0.5;
      const panelY = 24;

      const feederX = width * 0.5;
      const feederPts = [
        { x: feederX, y: 0 },
        { x: feederX, y: panelY }
      ];

      const masterRect = { x: panelX + 12, y: panelY + 12, w: panelW - 24, h: 42 };

      // 5 кликабельных тумблеров-автоматов в один горизонтальный ряд внутри щита
      const chipGap = 6;
      const innerW = panelW - 24;
      const chipW = (innerW - chipGap * 4) / 5;
      const chipH = 56;
      const chipY = panelY + 62;

      // 5 узлов потребителей в один ровный ряд внизу блока
      const nodeY = height - 48;
      const nodeSpanW = Math.min(width - padX * 2, 560);
      const nodeLeft = (width - nodeSpanW) * 0.5;
      const nodeStepX = nodeSpanW / 5;
      const nodeR = width < 420 ? 17 : 20;

      const branches = TARGETS.map((target, i) => {
        const chipRect = {
          x: panelX + 12 + i * (chipW + chipGap),
          y: chipY,
          w: chipW,
          h: chipH
        };
        const startX = chipRect.x + chipW * 0.5;
        const startY = panelY + panelH;

        const endX = nodeLeft + nodeStepX * (i + 0.5);
        const endY = nodeY - nodeR;

        // Аккуратный симметричный веер сверху вниз
        const midY = startY + (endY - startY) * (i === 2 ? 0.5 : (i === 1 || i === 3 ? 0.56 : 0.38));
        const rawPts = Math.abs(endX - startX) < 2
          ? [{ x: startX, y: startY }, { x: endX, y: endY }]
          : [
              { x: startX, y: startY },
              { x: startX, y: midY },
              { x: endX, y: midY },
              { x: endX, y: endY }
            ];

        const sampled = sampleRoundedPolyline(rawPts, 10);

        return {
          target,
          smoothPts: sampled.smoothPts,
          segs: sampled.segs,
          totalLen: sampled.totalLen,
          startX,
          startY,
          endX,
          endY,
          nodeCenterY: nodeY,
          nodeR,
          rowRect: chipRect,
          cardRect: { x: endX - nodeR - 8, y: nodeY - nodeR - 4, w: (nodeR + 8) * 2, h: nodeR * 2 + 26 }
        };
      });

      return { isMobile: true, laptop: false, panelX, panelY, panelW, panelH, feederPts, masterRect, branches };
    }

    // ==================== ДЕСКТОПНАЯ ГОРИЗОНТАЛЬНАЯ СХЕМА (> 1060px) ====================
    const laptop = width < 1340;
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

    const panelW = laptop ? 174 : 196;
    const panelH = Math.min(safeH - 16, laptop ? 276 : 298);

    const cardW = laptop ? 168 : 190;
    const cardH = Math.min(48, Math.floor((safeH - 36) / 5));
    const rightMargin = laptop ? 24 : Math.max(36, (width - 1360) * 0.5 + 24);
    const cardX = width - rightMargin - cardW;

    const gapBetween = laptop ? 86 : 124;
    const panelX = Math.max(laptop ? 565 : 640, cardX - gapBetween - panelW);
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

    return { isMobile: false, laptop, panelX, panelY, panelW, panelH, feederPts, masterRect, branches };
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
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(resize);
  }
  resize();

  const hitTest = (x, y, geo) => {
    const mr = geo.masterRect;
    if (x >= mr.x && x <= mr.x + mr.w && y >= mr.y && y <= mr.y + mr.h) {
      return { branch: -1, master: true };
    }

    for (let i = 0; i < geo.branches.length; i++) {
      const br = geo.branches[i];
      const r = br.rowRect;
      const c = br.cardRect;
      if (x >= r.x - 4 && x <= r.x + r.w + 4 && y >= r.y - 3 && y <= r.y + r.h + 3) {
        return { branch: i, master: false };
      }
      if (x >= c.x - 4 && x <= c.x + c.w + 4 && y >= c.y - 3 && y <= c.y + c.h + 3) {
        return { branch: i, master: false };
      }
    }
    return { branch: -1, master: false };
  };

  if (heroSection) {
    heroSection.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const geo = cachedGeo || buildGeometry();
      const hit = hitTest(x, y, geo);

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
      hoveredBranch = -1;
      hoveredMaster = false;
      heroSection.style.cursor = '';
    }, { passive: true });

    heroSection.addEventListener('click', (e) => {
      if (e.target.closest('a, button')) return;
      const rect = canvas.getBoundingClientRect();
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

  const drawTargetIcon = (type, cx, cy, color, scale = 1) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.65;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (type === 'led') {
      ctx.beginPath();
      ctx.arc(0, -1.2, 4.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-2.2, 5.2);
      ctx.lineTo(2.2, 5.2);
      ctx.moveTo(-1.6, 7.4);
      ctx.lineTo(1.6, 7.4);
      ctx.stroke();
      for (let a = 0; a < 5; a++) {
        const ang = -Math.PI * 0.92 + (a * Math.PI * 0.84) / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * 6.4, -1.2 + Math.sin(ang) * 6.4);
        ctx.lineTo(Math.cos(ang) * 8.4, -1.2 + Math.sin(ang) * 8.4);
        ctx.stroke();
      }
    } else if (type === 'pc') {
      roundRect(-8.5, -6.5, 17, 11, 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-3.5, 7.5);
      ctx.lineTo(3.5, 7.5);
      ctx.moveTo(0, 4.5);
      ctx.lineTo(0, 7.5);
      ctx.stroke();
    } else if (type === 'cold') {
      for (let a = 0; a < 3; a++) {
        const ang = (a * Math.PI) / 3;
        const dx = Math.cos(ang) * 7.6;
        const dy = Math.sin(ang) * 7.6;
        ctx.beginPath();
        ctx.moveTo(-dx, -dy);
        ctx.lineTo(dx, dy);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'oven') {
      roundRect(-7.5, -7.5, 15, 15, 2.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-7.5, -2);
      ctx.lineTo(7.5, -2);
      ctx.stroke();
      roundRect(-4.5, 1, 9, 4.5, 1);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-3.5, -4.8, 0.9, 0, Math.PI * 2);
      ctx.arc(0, -4.8, 0.9, 0, Math.PI * 2);
      ctx.arc(3.5, -4.8, 0.9, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'cnc') {
      ctx.beginPath();
      ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
      ctx.stroke();
      for (let a = 0; a < 8; a++) {
        const ang = (a * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * 5.4, Math.sin(ang) * 5.4);
        ctx.lineTo(Math.cos(ang) * 7.8, Math.sin(ang) * 7.8);
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  // OLED-дисплей щита (общий для десктопа и мобилки)
  const drawOled = (mr, anyOn, tSec) => {
    const oledGrad = ctx.createLinearGradient(mr.x, mr.y, mr.x, mr.y + mr.h);
    oledGrad.addColorStop(0, '#0a182b');
    oledGrad.addColorStop(1, '#071120');
    roundRect(mr.x, mr.y, mr.w, mr.h, 10);
    ctx.fillStyle = oledGrad;
    ctx.fill();
    ctx.lineWidth = hoveredMaster ? 1.5 : 1;
    ctx.strokeStyle = hoveredMaster ? '#38bdf8' : 'rgba(92, 192, 255, 0.24)';
    ctx.stroke();

    const compactOled = mr.w > 220;

    ctx.fillStyle = anyOn ? '#f1f5f9' : '#64748b';
    ctx.font = '700 10.5px "JetBrains Mono", monospace';
    ctx.fillText(anyOn ? '380V' : 'OFF', mr.x + 12, mr.y + (compactOled ? 25 : 17));

    ctx.fillStyle = anyOn ? '#5cc0ff' : '#64748b';
    ctx.font = '700 10.5px "JetBrains Mono", monospace';
    ctx.fillText(`${displayedKw.toFixed(1)} кВт`, mr.x + 52, mr.y + (compactOled ? 25 : 17));

    // Зелёный диод статуса
    const ledX = mr.x + mr.w - 14;
    const ledY = mr.y + (compactOled ? mr.h * 0.5 : 13);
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
    const waveX0 = compactOled ? mr.x + 126 : mr.x + 11;
    const waveW = compactOled ? Math.max(40, mr.w - 156) : (mr.w - 22);
    const waveY = compactOled ? mr.y + mr.h * 0.5 : mr.y + 33;
    for (let px = 0; px <= waveW; px += 2) {
      const norm = px / waveW;
      const amp = anyOn ? (compactOled ? 6.5 : 4.8) * Math.sin(norm * Math.PI) : 0.4;
      const sy = waveY + Math.sin(norm * Math.PI * 4 - tSec * 3.6) * amp;
      if (px === 0) ctx.moveTo(waveX0 + px, sy);
      else ctx.lineTo(waveX0 + px, sy);
    }
    ctx.strokeStyle = anyOn ? 'rgba(56, 189, 248, 0.85)' : 'rgba(100, 116, 139, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  };

  // Мобильный горизонтальный щит (сверху блока)
  const drawMobileSwitchboard = (geo, isLight, tSec) => {
    const { panelX: x, panelY: y, panelW: w, panelH: h, masterRect } = geo;
    const anyOn = TARGETS.some((t) => t.on);

    ctx.save();
    ctx.shadowColor = isLight ? 'rgba(16, 54, 102, 0.11)' : 'rgba(0, 0, 0, 0.44)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;

    const bodyGrad = ctx.createLinearGradient(x, y, x, y + h);
    if (isLight) {
      bodyGrad.addColorStop(0, '#ffffff');
      bodyGrad.addColorStop(1, '#f3f7fc');
    } else {
      bodyGrad.addColorStop(0, '#132846');
      bodyGrad.addColorStop(1, '#0b192e');
    }
    roundRect(x, y, w, h, 14);
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = isLight ? 'rgba(24, 110, 200, 0.22)' : 'rgba(92, 192, 255, 0.32)';
    ctx.stroke();

    if (ledBrightness > 0.05) {
      ctx.save();
      ctx.globalAlpha = ledBrightness * 0.9;
      const barGrad = ctx.createLinearGradient(x + 24, y, x + w - 24, y);
      barGrad.addColorStop(0, 'rgba(250, 204, 21, 0)');
      barGrad.addColorStop(0.5, isLight ? '#eab308' : '#fde047');
      barGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
      ctx.fillStyle = barGrad;
      roundRect(x + 24, y, w - 48, 3, 2);
      ctx.fill();
      ctx.restore();
    }

    drawOled(masterRect, anyOn, tSec);

    // 5 кликабельных вертикальных модулей-тумблеров в один ряд (C10..C40)
    geo.branches.forEach((br, i) => {
      const r = br.rowRect;
      const t = br.target;
      const isHot = hoveredBranch === i;
      const accent = isLight ? t.colorLight : t.colorDark;

      roundRect(r.x, r.y, r.w, r.h, 8);
      ctx.fillStyle = isLight
        ? (isHot ? '#edf5ff' : (t.on ? '#ffffff' : '#f1f5f9'))
        : (isHot ? 'rgba(24, 130, 230, 0.22)' : (t.on ? 'rgba(19, 43, 77, 0.78)' : 'rgba(11, 22, 38, 0.55)'));
      ctx.fill();
      ctx.lineWidth = isHot ? 1.5 : 1;
      ctx.strokeStyle = isHot
        ? accent
        : (isLight ? 'rgba(16, 54, 102, 0.14)' : 'rgba(92, 192, 255, 0.18)');
      ctx.stroke();

      const cx = r.x + r.w * 0.5;
      // Номинал сверху
      ctx.textAlign = 'center';
      ctx.fillStyle = t.on ? (isLight ? '#0b172a' : '#f1f5f9') : (isLight ? '#94a3b8' : '#64748b');
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.fillText(t.rating, cx, r.y + 15);

      // Компактный тумблер по центру
      const swW = 24, swH = 13;
      const swX = cx - swW * 0.5, swY = r.y + 22;
      roundRect(swX, swY, swW, swH, 6.5);
      ctx.fillStyle = t.on ? accent : (isLight ? '#cbd5e1' : '#334155');
      ctx.fill();

      const knobCx = t.on ? swX + swW - 6.5 : swX + 6.5;
      ctx.beginPath();
      ctx.arc(knobCx, swY + 6.5, 4.4, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      // Фаза снизу
      ctx.fillStyle = t.on ? accent : (isLight ? '#94a3b8' : '#64748b');
      ctx.font = '700 8.5px "JetBrains Mono", monospace';
      ctx.fillText(t.on ? t.phase : 'OFF', cx, r.y + 49);
      ctx.textAlign = 'left';

      // Нижняя клемма выхода кабеля
      ctx.fillStyle = t.on ? accent : (isLight ? '#cbd5e1' : '#475569');
      ctx.beginPath();
      ctx.arc(br.startX, br.startY, 2.8, 0, Math.PI * 2);
      ctx.fill();
    });

    // Нижняя строка шин PE / N внутри щита
    const footY = y + h - 10;
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(x + 18, footY - 3, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isLight ? '#5c728c' : '#8aa5c4';
    ctx.font = '700 8px "JetBrains Mono", monospace';
    ctx.fillText('PE', x + 24, footY);

    ctx.fillStyle = '#3b82f6';
    ctx.beginPath();
    ctx.arc(x + 44, footY - 3, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isLight ? '#5c728c' : '#8aa5c4';
    ctx.fillText('N', x + 50, footY);

    ctx.textAlign = 'right';
    ctx.fillStyle = isLight ? '#7a90a8' : '#647d9c';
    ctx.font = '600 8px "JetBrains Mono", monospace';
    ctx.fillText('Нажмите на линию', x + w - 14, footY);
    ctx.textAlign = 'left';

    ctx.restore();
  };

  // Десктопный вертикальный щит
  const drawDesktopSwitchboard = (geo, isLight, tSec) => {
    const { panelX: x, panelY: y, panelW: w, panelH: h, masterRect } = geo;
    const anyOn = TARGETS.some((t) => t.on);

    ctx.save();
    ctx.shadowColor = isLight ? 'rgba(16, 54, 102, 0.12)' : 'rgba(0, 0, 0, 0.48)';
    ctx.shadowBlur = 30;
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

    drawOled(masterRect, anyOn, tSec);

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

  // Карточка узла (десктоп)
  const drawDesktopNodeCard = (br, isLight, isHot) => {
    const c = br.cardRect;
    const t = br.target;
    const isOn = t.on;
    const accent = isOn
      ? (isLight ? t.colorLight : t.colorDark)
      : (isLight ? '#94a3b8' : '#475569');

    ctx.save();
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

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(c.x, br.endY, 2.8, 0, Math.PI * 2);
    ctx.fill();

    const icX = c.x + 24;
    const icY = br.endY;
    ctx.beginPath();
    ctx.arc(icX, icY, 15, 0, Math.PI * 2);
    ctx.fillStyle = isOn
      ? (isLight ? 'rgba(24, 130, 230, 0.09)' : 'rgba(56, 189, 248, 0.12)')
      : (isLight ? 'rgba(148, 163, 184, 0.14)' : 'rgba(71, 85, 105, 0.2)');
    ctx.fill();

    drawTargetIcon(t.id, icX, icY, accent, 1);

    ctx.fillStyle = isOn ? (isLight ? '#0b172a' : '#f1f5f9') : (isLight ? '#94a3b8' : '#64748b');
    ctx.font = '700 11.5px "Manrope", sans-serif';
    ctx.fillText(t.label, c.x + 47, br.endY - 2);

    ctx.fillStyle = isOn ? (isLight ? '#5c728c' : '#8aa5c4') : (isLight ? '#94a3b8' : '#64748b');
    ctx.font = '600 9.2px "JetBrains Mono", monospace';
    ctx.fillText(isOn ? t.sub : 'Отключено', c.x + 47, br.endY + 12);

    ctx.restore();
  };

  // Компактный чёткий узел снизу (мобильная версия)
  const drawMobileNode = (br, isLight, isHot) => {
    const t = br.target;
    const isOn = t.on;
    const cx = br.endX;
    const cy = br.nodeCenterY;
    const r = br.nodeR;
    const accent = isOn
      ? (isLight ? t.colorLight : t.colorDark)
      : (isLight ? '#94a3b8' : '#475569');

    ctx.save();
    ctx.shadowColor = isLight ? 'rgba(16, 54, 102, 0.09)' : 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = isLight ? (isOn ? '#ffffff' : '#eef2f6') : (isOn ? '#0d203b' : '#0a1422');
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.lineWidth = isHot ? 2 : 1.4;
    ctx.strokeStyle = isHot
      ? accent
      : (isOn
        ? (isLight ? 'rgba(16, 54, 102, 0.2)' : 'rgba(92, 192, 255, 0.32)')
        : (isLight ? 'rgba(100, 116, 139, 0.22)' : 'rgba(100, 116, 139, 0.2)'));
    ctx.stroke();

    drawTargetIcon(t.id, cx, cy, accent, r < 19 ? 0.85 : 0.95);

    ctx.textAlign = 'center';
    ctx.fillStyle = isOn ? (isLight ? '#0b172a' : '#f1f5f9') : (isLight ? '#94a3b8' : '#64748b');
    ctx.font = `700 ${width < 400 ? '9.5px' : '10.5px'} "Manrope", sans-serif`;
    ctx.fillText(t.shortLabel, cx, cy + r + 15);
    ctx.textAlign = 'left';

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

    // 1. Фон + тонкая чертёжная сетка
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
      const lx = geo.isMobile ? width * 0.5 : (geo.branches[0].cardRect.x + 40);
      const ly = geo.isMobile ? 48 : (geo.branches[0].endY + 30);
      const ledGlow = ctx.createRadialGradient(lx, ly, 14, lx, ly, Math.max(width * 0.32, 260));
      ledGlow.addColorStop(0, `rgba(250, 204, 21, ${(isLight ? 0.13 : 0.15) * ledBrightness})`);
      ledGlow.addColorStop(0.5, `rgba(56, 189, 248, ${(isLight ? 0.05 : 0.08) * ledBrightness})`);
      ledGlow.addColorStop(1, 'rgba(250, 204, 21, 0)');
      ctx.fillStyle = ledGlow;
      ctx.fillRect(0, 0, width, height);
    }

    const step = geo.isMobile ? 32 : 44;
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

    // 2. Вводная силовая линия сверху в щит
    ctx.strokeStyle = isLight ? 'rgba(15, 111, 209, 0.26)' : 'rgba(92, 192, 255, 0.28)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(geo.feederPts[0].x, geo.feederPts[0].y);
    ctx.lineTo(geo.feederPts[1].x, geo.feederPts[1].y);
    ctx.stroke();

    if (!prefersReduced && anyOn && !geo.isMobile) {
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

    // 3. Сглаженные трассы (100% чёткие на всех экранах — никакой тусклости!)
    geo.branches.forEach((br, idx) => {
      const isHot = hoveredBranch === idx;
      const isOn = br.target.on;
      const accent = isLight ? br.target.colorLight : br.target.colorDark;

      ctx.save();
      if (!isOn) {
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = isLight ? 'rgba(100, 116, 139, 0.24)' : 'rgba(100, 116, 139, 0.26)';
        ctx.lineWidth = 1.4;
      } else {
        ctx.strokeStyle = isHot
          ? accent
          : (isLight ? 'rgba(22, 68, 122, 0.20)' : 'rgba(92, 192, 255, 0.24)');
        ctx.lineWidth = isHot ? 2.3 : 1.7;
      }
      strokeSmoothPath(br.smoothPts);
      ctx.restore();
    });

    // 4. Плавный шелковистый поток энергии по дугам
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
        const tailLen = p.boost ? 0.20 : 0.16;
        const edgeFade = smoothstep(0.0, 0.08, p.t) * (1.0 - smoothstep(0.90, 1.0, p.t));
        const baseAlpha = (p.boost ? 0.92 : 0.76) * edgeFade;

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

    // 5. Щит и узлы (своя идеальная раскладка для мобилки и для десктопа)
    if (geo.isMobile) {
      drawMobileSwitchboard(geo, isLight, tSec);
      geo.branches.forEach((br, idx) => drawMobileNode(br, isLight, hoveredBranch === idx));
    } else {
      drawDesktopSwitchboard(geo, isLight, tSec);
      geo.branches.forEach((br, idx) => drawDesktopNodeCard(br, isLight, hoveredBranch === idx));

      const fade = ctx.createLinearGradient(0, height - 56, 0, height);
      fade.addColorStop(0, isLight ? 'rgba(244, 247, 251, 0)' : 'rgba(6, 14, 26, 0)');
      fade.addColorStop(1, isLight ? 'rgba(244, 247, 251, 0.96)' : 'rgba(6, 14, 26, 0.96)');
      ctx.fillStyle = fade;
      ctx.fillRect(0, height - 56, width, 56);
    }
  };

  requestAnimationFrame(draw);
})();
