// Живая инженерная схема распределения электроэнергии для Hero Energy Control
// Путь тока по кабельным трассам от щита с автоматикой (ГРЩ 380V)
// до потребителей: Сервер/ПК, Печь/Кухня, Холод/Климат, Станок/КИПиА.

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

  // 4 конечных потребителя с фирменными цветами и типом иконки
  const TARGETS = [
    {
      id: 'pc',
      label: 'ПК И СЕРВЕР',
      sub: 'L1 · ИБП 220V',
      colorLight: '#1882e6',
      colorDark: '#38bdf8',
      ry: 0.19,
      rx: 0.90
    },
    {
      id: 'oven',
      label: 'ПЕЧЬ И КУХНЯ',
      sub: 'L2 · 380V 18 кВт',
      colorLight: '#d97706',
      colorDark: '#f59e0b',
      ry: 0.41,
      rx: 0.92
    },
    {
      id: 'cold',
      label: 'ХОЛОД И КЛИМАТ',
      sub: 'L3 · Чиллер / Камера',
      colorLight: '#0284c7',
      colorDark: '#22d3ee',
      ry: 0.63,
      rx: 0.90
    },
    {
      id: 'cnc',
      label: 'СТАНОК / КИПиА',
      sub: '3Ф · Автоматика',
      colorLight: '#0d9488',
      colorDark: '#2dd4bf',
      ry: 0.84,
      rx: 0.88
    }
  ];

  // Бегущие импульсы тока по каждой ветке
  const pulses = [];
  TARGETS.forEach((_, idx) => {
    pulses.push({ branch: idx, t: idx * 0.24, speed: 0.22 + idx * 0.015, boost: false });
    pulses.push({ branch: idx, t: (idx * 0.24 + 0.5) % 1, speed: 0.22 + idx * 0.015, boost: false });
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

  if (heroSection) {
    heroSection.addEventListener('mousemove', (e) => {
      const rect = heroSection.getBoundingClientRect();
      mouse.x = e.clientX - rect.left;
      mouse.y = e.clientY - rect.top;
      mouse.active = true;
    }, { passive: true });

    heroSection.addEventListener('mouseleave', () => {
      mouse.active = false;
      hoveredBranch = -1;
    }, { passive: true });

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      }, { threshold: 0.02 });
      io.observe(heroSection);
    }
  }

  // Построение ортогональной (CAD) ломаной линии от выхода щита к узлу потребителя
  const buildGeometry = () => {
    const compact = width < 1020;
    // Щит автоматики расположен в правой части экрана, не перекрывая текст слева
    const panelW = compact ? 104 : 126;
    const panelH = compact ? 156 : 196;
    const panelX = compact ? width * 0.54 : Math.max(width * 0.57, width - 560);
    const panelY = height * 0.48 - panelH * 0.5;

    // Вводная магистраль к щиту сверху/справа
    const feederPts = [
      { x: panelX + panelW * 0.5, y: 0 },
      { x: panelX + panelW * 0.5, y: panelY }
    ];

    const branches = TARGETS.map((target, i) => {
      const startX = panelX + panelW;
      const startY = panelY + panelH * (0.22 + i * 0.186);

      const endX = compact ? width - 38 : Math.min(width - 148, panelX + panelW + 255 + (i % 2 === 1 ? 26 : 0));
      const endY = height * (0.16 + i * 0.215);

      // Промежуточные колена кабельной трассы (ортогональные, с разнесёнными вертикалями, чтобы кабели не слипались)
      const elbow1X = startX + 34 + (i === 1 || i === 2 ? 24 : 0) + (i === 3 ? 12 : 0);
      const elbow2X = elbow1X + 46 + (i === 0 ? 18 : i === 3 ? 8 : 28);

      const pts = [
        { x: startX, y: startY },
        { x: elbow1X, y: startY },
        { x: elbow1X, y: endY },
        { x: endX, y: endY }
      ];

      // Вычисляем общую длину и сегменты для равномерного движения импульса тока
      let totalLen = 0;
      const segs = [];
      for (let s = 0; s < pts.length - 1; s++) {
        const dx = pts[s + 1].x - pts[s].x;
        const dy = pts[s + 1].y - pts[s].y;
        const len = Math.hypot(dx, dy);
        segs.push({ x1: pts[s].x, y1: pts[s].y, x2: pts[s + 1].x, y2: pts[s + 1].y, len, acc: totalLen });
        totalLen += len;
      }

      return { target, pts, segs, totalLen, startX, startY, endX, endY, elbow1X, elbow2X };
    });

    return { compact, panelX, panelY, panelW, panelH, feederPts, branches };
  };

  // Точка на кабеле по параметру t ∈ [0..1]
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

  // Скруглённый прямоугольник
  const roundRect = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };

  // Рисование аккуратных инженерных иконок для 4 потребителей
  const drawTargetIcon = (type, cx, cy, color) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.75;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (type === 'pc') {
      // Монитор / серверный узел
      roundRect(cx - 10, cy - 8, 20, 13, 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 4, cy + 9);
      ctx.lineTo(cx + 4, cy + 9);
      ctx.moveTo(cx, cy + 5);
      ctx.lineTo(cx, cy + 9);
      ctx.stroke();
    } else if (type === 'oven') {
      // Профессиональная печь / конвектомат
      roundRect(cx - 9, cy - 9, 18, 18, 2.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy - 3);
      ctx.lineTo(cx + 9, cy - 3);
      ctx.stroke();
      roundRect(cx - 5.5, cy + 0.5, 11, 5.5, 1.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx - 4.5, cy - 6, 1.1, 0, Math.PI * 2);
      ctx.arc(cx, cy - 6, 1.1, 0, Math.PI * 2);
      ctx.arc(cx + 4.5, cy - 6, 1.1, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'cold') {
      // Снежинка / холодильная машина
      for (let a = 0; a < 3; a++) {
        const ang = (a * Math.PI) / 3;
        const dx = Math.cos(ang) * 9;
        const dy = Math.sin(ang) * 9;
        ctx.beginPath();
        ctx.moveTo(cx - dx, cy - dy);
        ctx.lineTo(cx + dx, cy + dy);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'cnc') {
      // Станок / промышленная автоматика (шестерня)
      ctx.beginPath();
      ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
      ctx.stroke();
      for (let a = 0; a < 8; a++) {
        const ang = (a * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * 6.2, cy + Math.sin(ang) * 6.2);
        ctx.lineTo(cx + Math.cos(ang) * 9.2, cy + Math.sin(ang) * 9.2);
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  // Рисование кабеля со скруглёнными углами 90°
  const strokeRoundedPath = (pts, radius) => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      ctx.arcTo(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, radius);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.stroke();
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

    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const geo = buildGeometry();

    // Проверка наведения курсора на конечные узлы
    let nextHover = -1;
    if (mouse.active && !geo.compact) {
      geo.branches.forEach((br, idx) => {
        if (Math.hypot(mouse.x - br.endX, mouse.y - br.endY) < 62) {
          nextHover = idx;
        }
      });
    }
    if (nextHover !== -1 && nextHover !== hoveredBranch) {
      // Пускаем дополнительный быстрый импульс при наведении на прибор
      pulses.push({ branch: nextHover, t: 0, speed: 0.55, boost: true });
    }
    hoveredBranch = nextHover;

    // 1. Фон Hero + деликатная инженерная сетка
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

    // Тонкая чертёжная сетка (шаг 44px)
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

    // На мобильных / планшетах делаем схему очень деликатной фоновой подложкой
    ctx.save();
    if (geo.compact) {
      ctx.globalAlpha = isLight ? 0.22 : 0.26;
    }

    // 2. Вводная силовая линия сверху в щит автоматики
    ctx.strokeStyle = isLight ? 'rgba(15, 111, 209, 0.26)' : 'rgba(92, 192, 255, 0.28)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(geo.feederPts[0].x, geo.feederPts[0].y);
    ctx.lineTo(geo.feederPts[1].x, geo.feederPts[1].y);
    ctx.stroke();

    // Импульс по вводной линии в щит
    if (!prefersReduced) {
      const ft = (tSec * 0.42) % 1;
      const fy = geo.feederPts[0].y + (geo.feederPts[1].y - geo.feederPts[0].y) * ft;
      const fx = geo.feederPts[0].x;
      const fGrad = ctx.createLinearGradient(fx, fy - 28, fx, fy + 6);
      fGrad.addColorStop(0, 'rgba(24, 130, 230, 0)');
      fGrad.addColorStop(1, isLight ? '#1882e6' : '#5cc0ff');
      ctx.strokeStyle = fGrad;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(fx, Math.max(0, fy - 28));
      ctx.lineTo(fx, fy);
      ctx.stroke();
    }

    // 3. Кабельные трассы от щита до каждого прибора
    geo.branches.forEach((br, idx) => {
      const isHot = hoveredBranch === idx;
      const accent = isLight ? br.target.colorLight : br.target.colorDark;

      // Основной контур кабеля
      ctx.strokeStyle = isHot
        ? accent
        : isLight
          ? 'rgba(22, 68, 122, 0.19)'
          : 'rgba(92, 192, 255, 0.22)';
      ctx.lineWidth = isHot ? 2.4 : 1.75;
      strokeRoundedPath(br.pts, 12);

      // Клеммные точки на поворотах и выходе из щита
      ctx.fillStyle = isHot ? accent : (isLight ? 'rgba(24, 130, 230, 0.45)' : 'rgba(92, 192, 255, 0.5)');
      ctx.beginPath();
      ctx.arc(br.startX, br.startY, 3.2, 0, Math.PI * 2);
      ctx.fill();
    });

    // 4. Бегущие импульсы тока по кабелям
    if (!prefersReduced) {
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i];
        p.t += p.speed * dt;
        if (p.t > 1) {
          if (p.boost) {
            pulses.splice(i, 1);
            continue;
          }
          p.t -= 1;
        }

        const br = geo.branches[p.branch];
        if (!br) continue;
        const accent = isLight ? br.target.colorLight : br.target.colorDark;

        // Хвост импульса (6 точек вдоль кабеля)
        const tailLen = p.boost ? 0.14 : 0.095;
        ctx.save();
        ctx.lineCap = 'round';
        for (let stepIdx = 0; stepIdx < 8; stepIdx++) {
          const tA = Math.max(0, p.t - tailLen * (stepIdx / 8));
          const tB = Math.max(0, p.t - tailLen * ((stepIdx + 1) / 8));
          const ptA = pointOnBranch(br, tA);
          const ptB = pointOnBranch(br, tB);
          ctx.strokeStyle = accent;
          ctx.globalAlpha = (1 - stepIdx / 8) * (geo.compact ? 0.28 : (p.boost ? 0.95 : 0.78));
          ctx.lineWidth = p.boost ? 3.4 : 2.6;
          ctx.beginPath();
          ctx.moveTo(ptA.x, ptA.y);
          ctx.lineTo(ptB.x, ptB.y);
          ctx.stroke();
        }

        // Светящаяся «головка» заряда
        const head = pointOnBranch(br, p.t);
        const glow = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, p.boost ? 14 : 10);
        glow.addColorStop(0, accent);
        glow.addColorStop(1, 'rgba(24, 130, 230, 0)');
        ctx.globalAlpha = geo.compact ? 0.25 : 0.8;
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(head.x, head.y, p.boost ? 14 : 10, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = geo.compact ? 0.35 : 1;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(head.x, head.y, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 5. Щит автоматики (ГРЩ / АВР)
    const { panelX, panelY, panelW, panelH } = geo;
    ctx.save();
    roundRect(panelX, panelY, panelW, panelH, 12);
    ctx.fillStyle = isLight ? 'rgba(255, 255, 255, 0.92)' : 'rgba(11, 28, 52, 0.9)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = isLight ? 'rgba(24, 130, 230, 0.34)' : 'rgba(92, 192, 255, 0.42)';
    ctx.stroke();

    // Шапка щита
    ctx.fillStyle = isLight ? '#0b172a' : '#f1f5f9';
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.fillText('ГРЩ · 380V', panelX + 14, panelY + 23);

    // Зелёный индикатор «Питание в норме»
    const ledPulse = 0.65 + 0.35 * Math.sin(tSec * 2.6);
    ctx.fillStyle = `rgba(34, 181, 88, ${ledPulse})`;
    ctx.beginPath();
    ctx.arc(panelX + panelW - 16, panelY + 19, 3.6, 0, Math.PI * 2);
    ctx.fill();

    // 4 DIN-модуля автоматических выключателей внутри щита
    for (let m = 0; m < 4; m++) {
      const my = panelY + panelH * (0.22 + m * 0.186) - 11;
      const mx = panelX + 14;
      const mw = panelW - 28;
      const mh = 22;
      const accent = isLight ? TARGETS[m].colorLight : TARGETS[m].colorDark;
      const isHot = hoveredBranch === m;

      roundRect(mx, my, mw, mh, 5);
      ctx.fillStyle = isLight ? '#f2f7fd' : 'rgba(19, 43, 77, 0.9)';
      ctx.fill();
      ctx.strokeStyle = isHot ? accent : (isLight ? 'rgba(16, 54, 102, 0.15)' : 'rgba(92, 192, 255, 0.22)');
      ctx.lineWidth = isHot ? 1.5 : 1;
      ctx.stroke();

      // Тумблер автомата (в положении ON)
      roundRect(mx + 6, my + 5, 14, 12, 2.5);
      ctx.fillStyle = accent;
      ctx.fill();

      // Маркировка линии (QF1..QF4)
      ctx.fillStyle = isLight ? '#48607a' : '#9bb2ce';
      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      ctx.fillText(`QF${m + 1} · ON`, mx + 26, my + 14);
    }

    // Нижняя подпись щита
    ctx.fillStyle = isLight ? '#647b96' : '#7b95b5';
    ctx.font = '600 9px "JetBrains Mono", monospace';
    ctx.fillText('АВТОМАТИКА · ГОСТ', panelX + 14, panelY + panelH - 10);
    ctx.restore();

    // 6. Конечные узлы-потребители (ПК, Печь, Холод, Станок)
    geo.branches.forEach((br, idx) => {
      const isHot = hoveredBranch === idx;
      const accent = isLight ? br.target.colorLight : br.target.colorDark;
      const r = 21;

      ctx.save();
      // Внешнее кольцо при наведении
      if (isHot) {
        ctx.strokeStyle = accent;
        ctx.globalAlpha = 0.28;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(br.endX, br.endY, r + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Круглая база узла
      ctx.beginPath();
      ctx.arc(br.endX, br.endY, r, 0, Math.PI * 2);
      ctx.fillStyle = isLight ? '#ffffff' : '#0d203b';
      ctx.fill();
      ctx.lineWidth = isHot ? 2 : 1.5;
      ctx.strokeStyle = isHot ? accent : (isLight ? 'rgba(16, 54, 102, 0.2)' : 'rgba(92, 192, 255, 0.34)');
      ctx.stroke();

      // Векторная иконка прибора
      drawTargetIcon(br.target.id, br.endX, br.endY, accent);

      // Подписи справа от узла (только на десктопе, где достаточно места)
      if (!geo.compact) {
        ctx.fillStyle = isLight ? '#0b172a' : '#f1f5f9';
        ctx.font = '700 10.5px "Manrope", sans-serif';
        ctx.fillText(br.target.label, br.endX + r + 11, br.endY - 2);

        ctx.fillStyle = isLight ? '#5c728c' : '#8aa5c4';
        ctx.font = '600 9.5px "JetBrains Mono", monospace';
        ctx.fillText(br.target.sub, br.endX + r + 11, br.endY + 12);
      }
      ctx.restore();
    });

    ctx.restore();

    // Мягкий градиент снизу, чтобы фон плавно переходил в следующую секцию
    const fade = ctx.createLinearGradient(0, height - 64, 0, height);
    fade.addColorStop(0, isLight ? 'rgba(244, 247, 251, 0)' : 'rgba(6, 14, 26, 0)');
    fade.addColorStop(1, isLight ? 'rgba(244, 247, 251, 0.96)' : 'rgba(6, 14, 26, 0.96)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, height - 64, width, 64);
  };

  requestAnimationFrame(draw);
})();
