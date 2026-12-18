// Живая инженерная схема распределения электроэнергии для Hero Energy Control
// Логичный порядок линий по возрастанию (C10 Свет/LED → C16 ПК → C25 Холод → C32 Печь → C40 Станок),
// идеально плавный поток энергии по скруглённым дугам трасс и адаптация под все экраны.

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

  // 5 линий строго по возрастанию номинала автомата и мощности нагрузки
  const TARGETS = [
    {
      id: 'led',
      rating: 'C10',
      phase: 'L1',
      kw: 2.4,
      label: 'СВЕТ И LED',
      sub: 'L1 · Свет 220V / 24V',
      colorLight: '#ca8a04',
      colorDark: '#facc15',
      on: true
    },
    {
      id: 'pc',
      rating: 'C16',
      phase: 'L2',
      kw: 4.8,
      label: 'ПК И СЕРВЕР',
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
      label: 'ХОЛОД И КЛИМАТ',
      sub: 'L3 · Камеры / Чиллер',
      colorLight: '#0284c7',
      colorDark: '#22d3ee',
      on: true
    },
    {
      id: 'oven',
      rating: 'C32',
      phase: '3Ф',
      kw: 14.0,
      label: 'ПЕЧЬ И КУХНЯ',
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
      label: 'СТАНОК / КИПиА',
      sub: '3Ф · Силовой привод',
      colorLight: '#0d9488',
      colorDark: '#2dd4bf',
      on: true
    }
  ];

  let displayedKw = TARGETS.reduce((acc, t) => acc + (t.on ? t.kw : 0), 0);

  // По 2 спокойных, плавных потока энергии на каждую линию
  const pulses = [];
  TARGETS.forEach((_, idx) => {
    pulses.push({ branch: idx, t: idx * 0.19, speed: 0.145, boost: false });
    pulses.push({ branch: idx, t: (idx * 0.19 + 0.5) % 1, speed: 0.145, boost: false });
  });

  // Сглаживание углов 90° в реальную дугу из микроточек — поток энергии идёт идеально плавно без рывков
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

      // Квадратичная кривая Безье (p1 -> curr -> p2) — 10 плавных шагов на поворот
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

    // Предвычисляем накопленные длины для равномерного движения с постоянной скоростью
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

    const panelW = compact ? 148 : (laptop ? 174 : 194);
    const panelH = compact ? 242 : (laptop ? 276 : 296);

    // Адаптивное размещение щита и узлов, чтобы на ноутбуках 1280px текст и схема никогда не пересекались
    const panelX = compact
      ? width * 0.50
      : laptop
        ? Math.max(width * 0.495, 575)
        : Math.max(width * 0.535, width - 630);
    const panelY = height * 0.49 - panelH * 0.5;

    const feederX = panelX + panelW * 0.5;
    const feederPts = [
      { x: feederX, y: 0 },
      { x: feederX, y: panelY }
    ];

    const masterRect = { x: panelX + 13, y: panelY + 13, w: panelW - 26, h: 48 };

    const firstRowY = panelY + 84;
    const lastRowY = panelY + panelH - 42;
    const stepY = (lastRowY - firstRowY) / (TARGETS.length - 1);

    const rightMargin = compact ? 42 : (laptop ? 148 : 176);
    const maxEndX = width - rightMargin;

    const branches = TARGETS.map((target, i) => {
      const startX = panelX + panelW;
      const startY = firstRowY + i * stepY;

      const rowRect = {
        x: panelX + 13,
        y: startY - 14,
        w: panelW - 26,
        h: 28
      };

      const targetSpan = laptop ? 168 : 230;
      const stagger = (i % 2 === 1 ? (laptop ? 12 : 18) : 0);
      const endX = Math.min(maxEndX, startX + targetSpan + stagger);
      const endY = height * (0.14 + i * 0.178);

      const avail = Math.max(40, endX - 24 - startX);
      const ratios = [0.22, 0.36, 0.48, 0.34, 0.20];
      const elbowX = startX + avail * ratios[i];

      const rawPts = [
        { x: startX, y: startY },
        { x: elbowX, y: startY },
        { x: elbowX, y: endY },
        { x: endX - 21, y: endY }
      ];

      const sampled = sampleRoundedPolyline(rawPts, 14);

      return {
        target,
        rawPts,
        smoothPts: sampled.smoothPts,
        segs: sampled.segs,
        totalLen: sampled.totalLen,
        startX,
        startY,
        endX,
        endY,
        rowRect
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
      if (x >= r.x - 4 && x <= r.x + r.w + 4 && y >= r.y - 2 && y <= r.y + r.h + 2) {
        return { branch: i, master: false };
      }
      if (x >= br.endX - 24 && x <= br.endX + 148 && Math.abs(y - br.endY) <= 24) {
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
        pulses.push({ branch: hit.branch, t: 0, speed: 0.34, boost: true });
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
          if (t.on) pulses.push({ branch: idx, t: 0, speed: 0.32, boost: true });
        });
      } else if (hit.branch !== -1) {
        const t = TARGETS[hit.branch];
        t.on = !t.on;
        if (t.on) {
          pulses.push({ branch: hit.branch, t: 0, speed: 0.34, boost: true });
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

  // Чистые минималистичные векторные иконки узлов
  const drawTargetIcon = (type, cx, cy, color) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.75;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (type === 'led') {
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
    } else if (type === 'pc') {
      roundRect(cx - 9.5, cy - 7.5, 19, 12.5, 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 4, cy + 8.5);
      ctx.lineTo(cx + 4, cy + 8.5);
      ctx.moveTo(cx, cy + 5);
      ctx.lineTo(cx, cy + 8.5);
      ctx.stroke();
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
    }
    ctx.restore();
  };

  // Современный щит с OLED-синусоидой, номиналами C10..C40 и фазами L1..3Ф
  const drawModernSwitchboard = (geo, isLight, tSec) => {
    const { panelX: x, panelY: y, panelW: w, panelH: h, masterRect } = geo;
    const anyOn = TARGETS.some((t) => t.on);

    ctx.save();

    ctx.shadowColor = isLight ? 'rgba(16, 54, 102, 0.13)' : 'rgba(0, 0, 0, 0.48)';
    ctx.shadowBlur = 32;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 14;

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
      ctx.globalAlpha = ledBrightness * 0.85;
      const barGrad = ctx.createLinearGradient(x + 22, y, x + w - 22, y);
      barGrad.addColorStop(0, 'rgba(250, 204, 21, 0)');
      barGrad.addColorStop(0.5, isLight ? '#eab308' : '#fde047');
      barGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
      ctx.fillStyle = barGrad;
      roundRect(x + 22, y, w - 44, 3, 2);
      ctx.fill();
      ctx.restore();
    }

    // Верхний OLED-дисплей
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
    ctx.fillText(anyOn ? '380V' : 'OFF', mr.x + 11, mr.y + 18);

    ctx.fillStyle = anyOn ? '#5cc0ff' : '#64748b';
    ctx.font = '700 10.5px "JetBrains Mono", monospace';
    ctx.fillText(`${displayedKw.toFixed(1)} кВт`, mr.x + 48, mr.y + 18);

    const ledX = mr.x + mr.w - 13;
    const ledY = mr.y + 14;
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
    const waveY = mr.y + 34;
    for (let px = 0; px <= waveW; px += 2) {
      const norm = px / waveW;
      const amp = anyOn ? 5.0 * Math.sin(norm * Math.PI) : 0.4;
      const sy = waveY + Math.sin(norm * Math.PI * 4 - tSec * 3.8) * amp;
      if (px === 0) ctx.moveTo(waveX0 + px, sy);
      else ctx.lineTo(waveX0 + px, sy);
    }
    ctx.strokeStyle = anyOn ? 'rgba(56, 189, 248, 0.85)' : 'rgba(100, 116, 139, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // 5 строк автоматов: тумблер + номинал (C10..C40) + фаза (L1..3Ф) + мощность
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

      // Плавный тумблер
      const swX = r.x + 7;
      const swY = r.y + 6;
      const swW = 26;
      const swH = 16;
      roundRect(swX, swY, swW, swH, 8);
      ctx.fillStyle = t.on ? accent : (isLight ? '#cbd5e1' : '#334155');
      ctx.fill();

      const knobCx = t.on ? swX + swW - 8 : swX + 8;
      ctx.beginPath();
      ctx.arc(knobCx, swY + 8, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      // Номинал автомата (C10, C16, C25, C32, C40) + фаза
      ctx.fillStyle = t.on ? (isLight ? '#0b172a' : '#f1f5f9') : (isLight ? '#94a3b8' : '#64748b');
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.fillText(t.rating, r.x + 39, r.y + 17.5);

      ctx.fillStyle = t.on ? accent : (isLight ? '#94a3b8' : '#64748b');
      ctx.font = '700 9px "JetBrains Mono", monospace';
      ctx.fillText(t.phase, r.x + 67, r.y + 17.5);

      // Мощность справа
      ctx.fillStyle = t.on ? (isLight ? '#5c728c' : '#8aa5c4') : (isLight ? '#94a3b8' : '#64748b');
      ctx.font = '600 9px "JetBrains Mono", monospace';
      const rightTxt = t.on ? `${t.kw.toFixed(1)} кВт` : 'OFF';
      ctx.fillText(rightTxt, r.x + r.w - (t.on ? 46 : 24), r.y + 17.5);

      // Клемма выхода кабеля
      ctx.fillStyle = t.on ? accent : (isLight ? '#cbd5e1' : '#475569');
      ctx.beginPath();
      ctx.arc(x + w, br.startY, 3.2, 0, Math.PI * 2);
      ctx.fill();
    });

    // Нижняя строка шин PE / N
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
    ctx.arc(x + 50, footY - 3, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isLight ? '#5c728c' : '#8aa5c4';
    ctx.fillText('N', x + 57, footY);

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

    // 1-я линия (индекс 0) — Свет и LED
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
      const lx = ledNode ? ledNode.endX - 40 : width * 0.8;
      const ly = height * 0.25;
      const ledGlow = ctx.createRadialGradient(lx, ly, 20, lx, ly, Math.max(width * 0.34, 340));
      ledGlow.addColorStop(0, `rgba(250, 204, 21, ${(isLight ? 0.13 : 0.15) * ledBrightness})`);
      ledGlow.addColorStop(0.45, `rgba(56, 189, 248, ${(isLight ? 0.05 : 0.09) * ledBrightness})`);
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
      ctx.globalAlpha = isLight ? 0.14 : 0.18;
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

    // 3. Сглаженные ортогональные кабельные трассы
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

    // 4. Идеально плавный поток энергии (24-точечный шлейф строго по дугам + мягкий вход/выход)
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
        const glowR = p.boost ? 13 : 9;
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
        ctx.arc(head.x, head.y, 2.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 5. Современный щит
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
        lGlow.addColorStop(0, `rgba(250, 204, 21, ${0.32 * ledBrightness})`);
        lGlow.addColorStop(1, 'rgba(250, 204, 21, 0)');
        ctx.fillStyle = lGlow;
        ctx.beginPath();
        ctx.arc(br.endX, br.endY, 34, 0, Math.PI * 2);
        ctx.fill();
      }

      if (isHot) {
        ctx.strokeStyle = accent;
        ctx.globalAlpha = 0.25;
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
        ctx.font = `700 ${geo.laptop ? '10px' : '10.5px'} "Manrope", sans-serif`;
        ctx.fillText(br.target.label, br.endX + r + 10, br.endY - 2);

        ctx.fillStyle = isOn ? (isLight ? '#5c728c' : '#8aa5c4') : (isLight ? '#94a3b8' : '#64748b');
        ctx.font = `600 ${geo.laptop ? '9px' : '9.5px'} "JetBrains Mono", monospace`;
        ctx.fillText(isOn ? br.target.sub : 'ЛИНИЯ ОБЕСТОЧЕНА', br.endX + r + 10, br.endY + 12);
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
