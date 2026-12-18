// Интерактивная инженерная сцена электропитания для Hero Energy Control
// Фирменная техническая иллюстрация щита (assets/figma/hero-panel.png) + живая телеметрия 380V / кВт,
// 5 кликабельных линий QF1–QF5 (ON/OFF), импульсы тока и управляемое LED-освещение.

(() => {
  const canvas = document.getElementById('heroWebgl');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const heroSection = canvas.closest('.hero') || canvas.parentElement;

  // Загружаем фирменную иллюстрацию щита с прозрачным фоном
  const panelImg = new Image();
  let panelReady = false;
  panelImg.onload = () => { panelReady = true; };
  panelImg.src = 'assets/figma/hero-panel.png';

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
      qf: 'QF1',
      kw: 8.5,
      label: 'ПК И СЕРВЕР',
      sub: 'L1 · ИБП 220V',
      colorLight: '#1882e6',
      colorDark: '#38bdf8',
      on: true
    },
    {
      id: 'oven',
      qf: 'QF2',
      kw: 18.0,
      label: 'ПЕЧЬ И КУХНЯ',
      sub: 'L2 · 380V 18 кВт',
      colorLight: '#d97706',
      colorDark: '#f59e0b',
      on: true
    },
    {
      id: 'cold',
      qf: 'QF3',
      kw: 11.4,
      label: 'ХОЛОД И КЛИМАТ',
      sub: 'L3 · Чиллер / Камера',
      colorLight: '#0284c7',
      colorDark: '#22d3ee',
      on: true
    },
    {
      id: 'cnc',
      qf: 'QF4',
      kw: 14.2,
      label: 'СТАНОК / КИПиА',
      sub: '3Ф · Автоматика',
      colorLight: '#0d9488',
      colorDark: '#2dd4bf',
      on: true
    },
    {
      id: 'led',
      qf: 'QF5',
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
    const panelH = compact ? Math.min(280, height * 0.56) : Math.min(340, height * 0.64);
    const panelW = panelH * (426 / 560);
    const panelX = compact ? width * 0.48 : Math.max(width * 0.525, width - 640);
    const panelY = height * 0.50 - panelH * 0.5 + 8;

    // Вводная магистраль сверху прямо к верхнему борту щита
    const feederPts = [
      { x: panelX + panelW * 0.52, y: 0 },
      { x: panelX + panelW * 0.52, y: panelY + panelH * 0.08 }
    ];

    // Верхняя кликабельная плашка телеметрии (главный рубильник)
    const masterRect = {
      x: panelX + panelW * 0.5 - 78,
      y: Math.max(14, panelY - 38),
      w: 156,
      h: 28
    };

    // Точки выхода 5 линий по правому борту щита (соответствуют рядам автоматов на иллюстрации)
    const portYRatios = [0.24, 0.38, 0.52, 0.66, 0.79];
    const portX = panelX + panelW * 0.90;

    const branches = TARGETS.map((target, i) => {
      const startX = portX;
      const startY = panelY + panelH * portYRatios[i];

      // Компактная кликабельная клемма-переключатель QF1..QF5 на выходе из щита
      const chipRect = {
        x: startX - 6,
        y: startY - 11,
        w: 44,
        h: 22
      };

      const endX = compact ? width - 44 : Math.min(width - 172, portX + 212 + (i % 2 === 1 ? 18 : 0));
      const endY = height * (0.14 + i * 0.178);

      const elbowOffsets = [62, 84, 102, 78, 58];
      const elbowX = startX + elbowOffsets[i];

      const pts = [
        { x: chipRect.x + chipRect.w, y: startY },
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

      return { target, pts, segs, totalLen, startX, startY, endX, endY, chipRect };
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
      const c = br.chipRect;
      // Клик/наведение на клемму QF1..QF5
      if (x >= c.x - 4 && x <= c.x + c.w + 4 && y >= c.y - 3 && y <= c.y + c.h + 3) {
        return { branch: i, master: false };
      }
      // Клик/наведение на узел потребителя справа
      if (x >= br.endX - 26 && x <= br.endX + 155 && Math.abs(y - br.endY) <= 25) {
        return { branch: i, master: false };
      }
    }

    // Клик по самой зоне рядов автоматов внутри щита тоже переключает ближайшую линию
    if (x >= geo.panelX + geo.panelW * 0.22 && x <= geo.panelX + geo.panelW * 0.88 &&
        y >= geo.panelY + geo.panelH * 0.18 && y <= geo.panelY + geo.panelH * 0.84) {
      let best = 0;
      let bestDist = Infinity;
      geo.branches.forEach((br, idx) => {
        const d = Math.abs(y - br.startY);
        if (d < bestDist) { bestDist = d; best = idx; }
      });
      return { branch: best, master: false };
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

  // Чистые минималистичные векторные иконки узлов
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

    // Мягкое LED-свечение от линии QF5
    if (ledBrightness > 0.01) {
      const ledNode = geo.branches[4];
      const lx = ledNode ? ledNode.endX - 40 : width * 0.8;
      const ly = height * 0.5;
      const ledGlow = ctx.createRadialGradient(lx, ly, 20, lx, ly, Math.max(width * 0.36, 360));
      ledGlow.addColorStop(0, `rgba(250, 204, 21, ${(isLight ? 0.14 : 0.16) * ledBrightness})`);
      ledGlow.addColorStop(0.45, `rgba(56, 189, 248, ${(isLight ? 0.06 : 0.10) * ledBrightness})`);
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
    ctx.strokeStyle = isLight ? 'rgba(15, 111, 209, 0.28)' : 'rgba(92, 192, 255, 0.3)';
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

    // 3. Кабельные трассы от щита до 5 узлов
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
          : (isLight ? 'rgba(22, 68, 122, 0.21)' : 'rgba(92, 192, 255, 0.24)');
        ctx.lineWidth = isHot ? 2.4 : 1.75;
      }
      strokeRoundedPath(br.pts, 12);
      ctx.restore();
    });

    // 4. Бегущие импульсы тока (только по включённым линиям)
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

    // 5. Фирменная техническая иллюстрация щита (hero-panel.png)
    if (panelReady) {
      ctx.save();
      ctx.shadowColor = isLight ? 'rgba(14, 42, 82, 0.18)' : 'rgba(56, 162, 255, 0.22)';
      ctx.shadowBlur = isLight ? 26 : 32;
      ctx.shadowOffsetX = isLight ? 6 : 0;
      ctx.shadowOffsetY = isLight ? 14 : 8;
      ctx.drawImage(panelImg, geo.panelX, geo.panelY, geo.panelW, geo.panelH);
      ctx.restore();

      // Живое красное свечение на 3 вольтметрах внизу иллюстрации щита, когда питание включено
      if (anyOn) {
        const vx = geo.panelX + geo.panelW * 0.445;
        const vy = geo.panelY + geo.panelH * 0.722;
        const vPulse = 0.55 + 0.35 * Math.sin(tSec * 3.1);
        const vGlow = ctx.createRadialGradient(vx, vy, 2, vx, vy, 22);
        vGlow.addColorStop(0, `rgba(239, 68, 68, ${vPulse * 0.5})`);
        vGlow.addColorStop(1, 'rgba(239, 68, 68, 0)');
        ctx.fillStyle = vGlow;
        ctx.beginPath();
        ctx.arc(vx, vy, 22, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Верхняя кликабельная плашка телеметрии щита (380V · кВт · Главный рубильник)
    if (!geo.compact) {
      const mr = geo.masterRect;
      ctx.save();
      roundRect(mr.x, mr.y, mr.w, mr.h, 8);
      ctx.fillStyle = isLight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(10, 24, 44, 0.94)';
      ctx.fill();
      ctx.lineWidth = hoveredMaster ? 1.6 : 1.2;
      ctx.strokeStyle = hoveredMaster
        ? '#1882e6'
        : (isLight ? 'rgba(24, 130, 230, 0.28)' : 'rgba(92, 192, 255, 0.34)');
      ctx.stroke();

      // Светодиод статуса
      ctx.fillStyle = anyOn ? '#22c55e' : '#ef4444';
      ctx.beginPath();
      ctx.arc(mr.x + 14, mr.y + mr.h / 2, 3.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isLight ? '#0b172a' : '#f1f5f9';
      ctx.font = '700 10.5px "JetBrains Mono", monospace';
      ctx.fillText(anyOn ? `380V · ${displayedKw.toFixed(1)} кВт` : 'ЩИТ ОБЕСТОЧЕН', mr.x + 25, mr.y + 18);
      ctx.restore();
    }

    // 5 кликабельных клемм-переключателей QF1–QF5 на выходе из щита
    geo.branches.forEach((br, idx) => {
      const c = br.chipRect;
      const t = br.target;
      const isHot = hoveredBranch === idx;
      const accent = isLight ? t.colorLight : t.colorDark;

      ctx.save();
      roundRect(c.x, c.y, c.w, c.h, 6);
      ctx.fillStyle = isLight
        ? (t.on ? '#ffffff' : '#eef2f6')
        : (t.on ? '#0f2542' : '#0b1524');
      ctx.fill();
      ctx.lineWidth = isHot ? 1.6 : 1.1;
      ctx.strokeStyle = isHot
        ? accent
        : (t.on
          ? (isLight ? 'rgba(24, 130, 230, 0.34)' : 'rgba(92, 192, 255, 0.38)')
          : (isLight ? 'rgba(100, 116, 139, 0.3)' : 'rgba(100, 116, 139, 0.25)'));
      ctx.stroke();

      // Индикатор ON/OFF слева на клемме
      ctx.fillStyle = t.on ? accent : (isLight ? '#94a3b8' : '#475569');
      ctx.beginPath();
      ctx.arc(c.x + 10, c.y + c.h / 2, 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = t.on ? (isLight ? '#0b172a' : '#f1f5f9') : (isLight ? '#94a3b8' : '#64748b');
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.fillText(t.qf, c.x + 18, c.y + 14.5);
      ctx.restore();
    });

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

    // Плавный переход в фон страницы снизу
    const fade = ctx.createLinearGradient(0, height - 56, 0, height);
    fade.addColorStop(0, isLight ? 'rgba(244, 247, 251, 0)' : 'rgba(6, 14, 26, 0)');
    fade.addColorStop(1, isLight ? 'rgba(244, 247, 251, 0.96)' : 'rgba(6, 14, 26, 0.96)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, height - 56, width, 56);
  };

  requestAnimationFrame(draw);
})();
