// Псевдореальная объёмная инженерная сцена распределения энергии для Hero Energy Control
// Металлический ГРЩ с DIN-автоматами и вольтметром → объёмные кабели со скобами и импульсами тока
// → 4 реальных объёмных узла: Сервер/ПК, Конвектомат/Печь, Чиллер/Холод (с вентилятором), Станок/КИПиА.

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

  const TARGETS = [
    {
      id: 'pc',
      label: 'ПК И СЕРВЕР',
      sub: 'L1 · ИБП 220V',
      colorLight: '#1882e6',
      colorDark: '#38bdf8',
      glowRgba: '24, 130, 230'
    },
    {
      id: 'oven',
      label: 'ПЕЧЬ И КУХНЯ',
      sub: 'L2 · 380V 18 кВт',
      colorLight: '#d97706',
      colorDark: '#f59e0b',
      glowRgba: '234, 148, 18'
    },
    {
      id: 'cold',
      label: 'ХОЛОД И КЛИМАТ',
      sub: 'L3 · -18°C / Чиллер',
      colorLight: '#0284c7',
      colorDark: '#22d3ee',
      glowRgba: '14, 165, 233'
    },
    {
      id: 'cnc',
      label: 'СТАНОК / КИПиА',
      sub: '3Ф · Автоматика',
      colorLight: '#0d9488',
      colorDark: '#2dd4bf',
      glowRgba: '20, 184, 166'
    }
  ];

  const pulses = [];
  TARGETS.forEach((_, idx) => {
    pulses.push({ branch: idx, t: idx * 0.25, speed: 0.21 + idx * 0.015, boost: false });
    pulses.push({ branch: idx, t: (idx * 0.25 + 0.5) % 1, speed: 0.21 + idx * 0.015, boost: false });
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

  const buildGeometry = () => {
    const compact = width < 1040;
    const panelW = compact ? 126 : 156;
    const panelH = compact ? 186 : 232;
    const panelX = compact ? width * 0.50 : Math.max(width * 0.555, width - 605);
    const panelY = height * 0.48 - panelH * 0.5;

    const feederPts = [
      { x: panelX + panelW * 0.5, y: 0 },
      { x: panelX + panelW * 0.5, y: panelY }
    ];

    const branches = TARGETS.map((target, i) => {
      const startX = panelX + panelW;
      const startY = panelY + 62 + i * ((panelH - 96) / 3);

      const endX = compact ? width - 54 : Math.min(width - 178, panelX + panelW + 240 + (i % 2 === 1 ? 22 : 0));
      const endY = height * (0.16 + i * 0.215);

      const elbowX = startX + 42 + (i === 1 ? 26 : i === 2 ? 42 : i === 3 ? 16 : 0);

      const pts = [
        { x: startX, y: startY },
        { x: elbowX, y: startY },
        { x: elbowX, y: endY },
        { x: endX - 28, y: endY }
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

      return { target, pts, segs, totalLen, startX, startY, endX, endY, elbowX };
    });

    return { compact, panelX, panelY, panelW, panelH, feederPts, branches };
  };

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

  const traceRoundedPath = (pts, radius, ox = 0, oy = 0) => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x + ox, pts[0].y + oy);
    for (let i = 1; i < pts.length - 1; i++) {
      ctx.arcTo(pts[i].x + ox, pts[i].y + oy, pts[i + 1].x + ox, pts[i + 1].y + oy, radius);
    }
    ctx.lineTo(pts[pts.length - 1].x + ox, pts[pts.length - 1].y + oy);
  };

  // Рисование объёмного кабеля с тенью, изоляцией, бликом и крепёжными скобами
  const drawRealisticCable = (pts, isLight, isHot, accent) => {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 1. Падающая тень кабеля на «стену»
    traceRoundedPath(pts, 14, 0, 4);
    ctx.strokeStyle = isLight ? 'rgba(15, 35, 65, 0.10)' : 'rgba(0, 0, 0, 0.42)';
    ctx.lineWidth = 7.5;
    ctx.stroke();

    // 2. Внешняя полимерная оболочка кабеля
    traceRoundedPath(pts, 14, 0, 0);
    ctx.strokeStyle = isHot
      ? (isLight ? '#2c4260' : '#2a476e')
      : (isLight ? '#5c728d' : '#1b314e');
    ctx.lineWidth = 5.4;
    ctx.stroke();

    // 3. Верхний световой блик (создаёт ощущение круглого объёмного кабеля)
    traceRoundedPath(pts, 14, 0, -1.1);
    ctx.strokeStyle = isHot
      ? accent
      : (isLight ? 'rgba(255, 255, 255, 0.58)' : 'rgba(130, 195, 255, 0.25)');
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 4. Металлические крепёжные скобы (клипсы) на горизонтальных участках
    const pStart = pts[0];
    const pEnd = pts[pts.length - 1];
    const pPrev = pts[pts.length - 2];
    const clips = [
      { x: pStart.x + 18, y: pStart.y },
      { x: (pPrev.x + pEnd.x) * 0.5, y: pEnd.y }
    ];
    clips.forEach((c) => {
      roundRect(c.x - 3, c.y - 5.5, 6, 11, 2);
      ctx.fillStyle = isLight ? '#b8c7da' : '#324d6e';
      ctx.fill();
      ctx.strokeStyle = isLight ? '#7c92ad' : '#5b7ba3';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    });

    ctx.restore();
  };

  // Рисование объёмного металлического шкафа ГРЩ
  const drawSwitchboard = (geo, isLight, tSec) => {
    const { panelX: x, panelY: y, panelW: w, panelH: h } = geo;
    ctx.save();

    // Глубокая тень шкафа
    ctx.shadowColor = isLight ? 'rgba(14, 42, 82, 0.16)' : 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetX = 6;
    ctx.shadowOffsetY = 12;

    // 3D боковая грань корпуса (справа и снизу)
    roundRect(x + 4, y + 4, w, h, 10);
    ctx.fillStyle = isLight ? '#9fb2c9' : '#091526';
    ctx.fill();

    // Основной металлический корпус
    ctx.shadowColor = 'transparent';
    const bodyGrad = ctx.createLinearGradient(x, y, x + w, y + h);
    if (isLight) {
      bodyGrad.addColorStop(0, '#ffffff');
      bodyGrad.addColorStop(0.55, '#eef3f9');
      bodyGrad.addColorStop(1, '#dce6f2');
    } else {
      bodyGrad.addColorStop(0, '#1a3252');
      bodyGrad.addColorStop(0.6, '#11233c');
      bodyGrad.addColorStop(1, '#0b182b');
    }
    roundRect(x, y, w, h, 10);
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = isLight ? 'rgba(24, 96, 178, 0.28)' : 'rgba(92, 192, 255, 0.36)';
    ctx.stroke();

    // Внутренняя фаска дверцы
    roundRect(x + 6, y + 6, w - 12, h - 12, 7);
    ctx.strokeStyle = isLight ? 'rgba(255, 255, 255, 0.85)' : 'rgba(120, 195, 255, 0.12)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 4 винта крепления по углам щита
    const screws = [
      [x + 11, y + 11], [x + w - 11, y + 11],
      [x + 11, y + h - 11], [x + w - 11, y + h - 11]
    ];
    screws.forEach(([sx, sy]) => {
      ctx.beginPath();
      ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = isLight ? '#9ab0c8' : '#3a5980';
      ctx.fill();
    });

    // Цифровой вольтметр / реле напряжения сверху щита
    roundRect(x + 14, y + 17, w - 28, 28, 5);
    ctx.fillStyle = '#0a1626';
    ctx.fill();
    ctx.strokeStyle = isLight ? 'rgba(16, 54, 102, 0.25)' : 'rgba(92, 192, 255, 0.3)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Живые цифры вольтметра (380V / 50Hz)
    const voltFlick = 380 + Math.round(Math.sin(tSec * 1.4) * 1);
    ctx.fillStyle = '#38e896';
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.fillText(`${voltFlick}V`, x + 22, y + 35);

    ctx.fillStyle = '#5cc0ff';
    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    ctx.fillText('50Hz', x + 64, y + 35);

    // Светодиод «Питание ОК» с мягким ореолом
    const ledA = 0.72 + 0.28 * Math.sin(tSec * 3.0);
    const ledX = x + w - 24;
    const ledY = y + 31;
    const ledGlow = ctx.createRadialGradient(ledX, ledY, 0, ledX, ledY, 9);
    ledGlow.addColorStop(0, `rgba(34, 211, 102, ${ledA})`);
    ledGlow.addColorStop(1, 'rgba(34, 211, 102, 0)');
    ctx.fillStyle = ledGlow;
    ctx.beginPath();
    ctx.arc(ledX, ledY, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.arc(ledX, ledY, 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Утопленная ниша под DIN-рейку
    roundRect(x + 12, y + 51, w - 24, h - 76, 6);
    ctx.fillStyle = isLight ? '#d8e3f0' : '#081220';
    ctx.fill();

    // 4 объёмных модульных автомата (QF1..QF4)
    for (let m = 0; m < 4; m++) {
      const cy = y + 62 + m * ((h - 96) / 3);
      const mx = x + 16;
      const my = cy - 13;
      const mw = w - 32;
      const mh = 26;
      const accent = isLight ? TARGETS[m].colorLight : TARGETS[m].colorDark;
      const isHot = hoveredBranch === m;

      // Корпус автомата с градиентом
      const modGrad = ctx.createLinearGradient(mx, my, mx, my + mh);
      if (isLight) {
        modGrad.addColorStop(0, '#ffffff');
        modGrad.addColorStop(1, '#e8eff7');
      } else {
        modGrad.addColorStop(0, '#1e395e');
        modGrad.addColorStop(1, '#132642');
      }
      roundRect(mx, my, mw, mh, 4);
      ctx.fillStyle = modGrad;
      ctx.fill();
      ctx.strokeStyle = isHot ? accent : (isLight ? 'rgba(16, 54, 102, 0.22)' : 'rgba(92, 192, 255, 0.26)');
      ctx.lineWidth = isHot ? 1.5 : 1;
      ctx.stroke();

      // Объёмный цветной тумблер (рычаг автомата)
      roundRect(mx + 6, my + 5, 16, 16, 3);
      ctx.fillStyle = accent;
      ctx.fill();
      // Блик на тумблере
      roundRect(mx + 8, my + 6.5, 12, 4, 1.5);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
      ctx.fill();

      // Маркировка и ампераж
      ctx.fillStyle = isLight ? '#1e334d' : '#dbeafe';
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.fillText(`QF${m + 1}`, mx + 28, my + 12);
      ctx.fillStyle = isLight ? '#647b96' : '#8aa5c4';
      ctx.font = '600 8.5px "JetBrains Mono", monospace';
      ctx.fillText(['C16', 'C32', 'C25', 'C40'][m], mx + 28, my + 22);

      // Металлический кабельный сальник на правом борту щита
      roundRect(x + w - 2, cy - 5, 7, 10, 2);
      ctx.fillStyle = isLight ? '#8ea4bd' : '#415f82';
      ctx.fill();
    }

    // Нижняя шильда «ENERGY CONTROL · ГРЩ»
    ctx.fillStyle = isLight ? '#526b88' : '#7b95b5';
    ctx.font = '700 8.5px "JetBrains Mono", monospace';
    ctx.fillText('ГРЩ · АВТОМАТИКА ГОСТ', x + 18, y + h - 10);

    ctx.restore();
  };

  // Рисование 4 псевдореальных объёмных блоков оборудования
  const drawEquipmentUnit = (br, isLight, isHot, tSec) => {
    const cx = br.endX;
    const cy = br.endY;
    const accent = isLight ? br.target.colorLight : br.target.colorDark;
    const uw = 54;
    const uh = 50;
    const x = cx - uw / 2;
    const y = cy - uh / 2;

    ctx.save();

    // Тень под прибором + мягкий цветной ореол при наведении
    ctx.shadowColor = isHot
      ? `rgba(${br.target.glowRgba}, ${isLight ? 0.32 : 0.5})`
      : (isLight ? 'rgba(14, 42, 82, 0.14)' : 'rgba(0, 0, 0, 0.45)');
    ctx.shadowBlur = isHot ? 22 : 14;
    ctx.shadowOffsetX = 3;
    ctx.shadowOffsetY = 6;

    // 3D подложка корпуса
    roundRect(x + 3, y + 3, uw, uh, 10);
    ctx.fillStyle = isLight ? '#b4c4d8' : '#081322';
    ctx.fill();

    // Лицевой металлический корпус прибора
    ctx.shadowColor = 'transparent';
    const cardGrad = ctx.createLinearGradient(x, y, x + uw, y + uh);
    if (isLight) {
      cardGrad.addColorStop(0, '#ffffff');
      cardGrad.addColorStop(1, '#e9f0f8');
    } else {
      cardGrad.addColorStop(0, '#193252');
      cardGrad.addColorStop(1, '#0e1e36');
    }
    roundRect(x, y, uw, uh, 10);
    ctx.fillStyle = cardGrad;
    ctx.fill();
    ctx.lineWidth = isHot ? 2 : 1.4;
    ctx.strokeStyle = isHot ? accent : (isLight ? 'rgba(16, 54, 102, 0.22)' : 'rgba(92, 192, 255, 0.3)');
    ctx.stroke();

    // Клеммный ввод кабеля слева от корпуса
    roundRect(x - 5, cy - 4.5, 6, 9, 1.5);
    ctx.fillStyle = isLight ? '#7c92ad' : '#4a6b91';
    ctx.fill();

    // Уникальная псевдореальная детализация для каждого из 4 устройств
    const type = br.target.id;
    if (type === 'pc') {
      // Серверная стойка / рабочая станция с монитором и мигающими диодами
      roundRect(x + 9, y + 9, 36, 22, 3);
      ctx.fillStyle = '#0b1829';
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // График нагрузки на экране
      ctx.beginPath();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.4;
      for (let gx = 0; gx <= 26; gx += 4) {
        const gy = y + 20 + Math.sin(tSec * 3.5 + gx * 0.45) * 4.2;
        if (gx === 0) ctx.moveTo(x + 14 + gx, gy);
        else ctx.lineTo(x + 14 + gx, gy);
      }
      ctx.stroke();

      // Подставка + блок с LED
      roundRect(x + 12, y + 35, 30, 7, 2);
      ctx.fillStyle = isLight ? '#c8d6e6' : '#1f3a5c';
      ctx.fill();
      ctx.fillStyle = (Math.sin(tSec * 6) > 0) ? '#22c55e' : '#1882e6';
      ctx.beginPath();
      ctx.arc(x + 37, y + 38.5, 1.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'oven') {
      // Профессиональный пароконвектомат из нержавейки
      roundRect(x + 9, y + 8, 36, 34, 4);
      ctx.fillStyle = isLight ? '#cfdbe8' : '#223852';
      ctx.fill();
      ctx.strokeStyle = isLight ? '#96acc4' : '#4c6c91';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Панель управления с ручками сверху
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(x + 11, y + 10, 32, 7);
      for (let k = 0; k < 3; k++) {
        ctx.fillStyle = k === 0 ? '#f59e0b' : '#94a3b8';
        ctx.beginPath();
        ctx.arc(x + 17 + k * 9, y + 13.5, 2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Стеклянная дверца с тёплым свечением ТЭНов внутри
      const heatPulse = 0.55 + 0.25 * Math.sin(tSec * 2.2);
      const ovenGrad = ctx.createRadialGradient(x + 27, y + 30, 2, x + 27, y + 30, 15);
      ovenGrad.addColorStop(0, `rgba(251, 146, 60, ${heatPulse})`);
      ovenGrad.addColorStop(1, '#1c1917');
      roundRect(x + 12, y + 20, 30, 19, 2.5);
      ctx.fillStyle = ovenGrad;
      ctx.fill();
      // Ручка дверцы
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(x + 15, y + 22, 24, 2);
    } else if (type === 'cold') {
      // Чиллер / холодильный агрегат с вращающимся вентилятором
      roundRect(x + 8, y + 8, 38, 34, 4);
      ctx.fillStyle = isLight ? '#dde8f4' : '#162f4d';
      ctx.fill();
      ctx.strokeStyle = isLight ? '#9bb4ce' : '#3e6691';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Круглая шахта вентилятора
      const fx = x + 23;
      const fy = y + 25;
      ctx.beginPath();
      ctx.arc(fx, fy, 11.5, 0, Math.PI * 2);
      ctx.fillStyle = '#0c1d33';
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Плавно вращающиеся лопасти вентилятора
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(prefersReduced ? 0.4 : tSec * 3.2);
      ctx.fillStyle = '#7dd3fc';
      for (let b = 0; b < 4; b++) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.ellipse(4.8, 0, 4.5, 2.1, 0.25, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Индикатор температуры справа
      ctx.fillStyle = '#0a1626';
      ctx.fillRect(x + 37, y + 12, 6, 26);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(x + 38.5, y + 24, 3, 12);
    } else if (type === 'cnc') {
      // Промышленный станок / блок КИПиА с вращающимся приводом и шкалой
      roundRect(x + 9, y + 8, 36, 34, 4);
      ctx.fillStyle = isLight ? '#d6e5e8' : '#122c38';
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Вращающаяся шестерня привода
      const gx = x + 22;
      const gy = y + 27;
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(prefersReduced ? 0 : tSec * 1.4);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 6.2, 0, Math.PI * 2);
      ctx.stroke();
      for (let a = 0; a < 8; a++) {
        const ang = (a * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * 7, Math.sin(ang) * 7);
        ctx.lineTo(Math.cos(ang) * 10, Math.sin(ang) * 10);
        ctx.stroke();
      }
      ctx.restore();

      // Цифровой датчик давления / частоты
      ctx.fillStyle = '#091822';
      ctx.fillRect(x + 34, y + 13, 8, 22);
      const barH = 8 + Math.round((0.5 + 0.5 * Math.sin(tSec * 2.6)) * 10);
      ctx.fillStyle = '#2dd4bf';
      ctx.fillRect(x + 36, y + 33 - barH, 4, barH);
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

    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const geo = buildGeometry();

    // Проверка наведения на любой из 4 приборов
    let nextHover = -1;
    if (mouse.active && !geo.compact) {
      geo.branches.forEach((br, idx) => {
        if (Math.hypot(mouse.x - br.endX, mouse.y - br.endY) < 62) {
          nextHover = idx;
        }
      });
    }
    if (nextHover !== -1 && nextHover !== hoveredBranch) {
      pulses.push({ branch: nextHover, t: 0, speed: 0.58, boost: true });
    }
    hoveredBranch = nextHover;

    // 1. Чистый фон стены + тонкая инженерная разметка
    ctx.clearRect(0, 0, width, height);
    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    if (isLight) {
      bgGrad.addColorStop(0, '#f7fafe');
      bgGrad.addColorStop(0.55, '#eff5fc');
      bgGrad.addColorStop(1, '#e6effa');
    } else {
      bgGrad.addColorStop(0, '#060e1a');
      bgGrad.addColorStop(0.6, '#09172b');
      bgGrad.addColorStop(1, '#0c1f3a');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    const step = 44;
    ctx.strokeStyle = isLight ? 'rgba(24, 110, 200, 0.05)' : 'rgba(56, 152, 245, 0.055)';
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
      ctx.globalAlpha = isLight ? 0.2 : 0.25;
    }

    // 2. Объёмный вводной силовой кабель сверху в щит
    drawRealisticCable(geo.feederPts, isLight, false, isLight ? '#1882e6' : '#5cc0ff');
    if (!prefersReduced) {
      const ft = (tSec * 0.45) % 1;
      const fy = geo.feederPts[0].y + (geo.feederPts[1].y - geo.feederPts[0].y) * ft;
      const fx = geo.feederPts[0].x;
      const fGlow = ctx.createRadialGradient(fx, fy, 0, fx, fy, 11);
      fGlow.addColorStop(0, isLight ? '#1882e6' : '#5cc0ff');
      fGlow.addColorStop(1, 'rgba(24, 130, 230, 0)');
      ctx.fillStyle = fGlow;
      ctx.beginPath();
      ctx.arc(fx, fy, 11, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Объёмные кабельные трассы от щита до каждого прибора
    geo.branches.forEach((br, idx) => {
      const isHot = hoveredBranch === idx;
      const accent = isLight ? br.target.colorLight : br.target.colorDark;
      drawRealisticCable(br.pts, isLight, isHot, accent);
    });

    // 4. Бегущие световые импульсы тока внутри/поверх кабелей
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
        const tailLen = p.boost ? 0.14 : 0.095;

        ctx.save();
        ctx.lineCap = 'round';
        for (let s = 0; s < 8; s++) {
          const tA = Math.max(0, p.t - tailLen * (s / 8));
          const tB = Math.max(0, p.t - tailLen * ((s + 1) / 8));
          const ptA = pointOnBranch(br, tA);
          const ptB = pointOnBranch(br, tB);
          ctx.strokeStyle = accent;
          ctx.globalAlpha = (1 - s / 8) * (geo.compact ? 0.25 : (p.boost ? 0.98 : 0.85));
          ctx.lineWidth = p.boost ? 3.8 : 2.8;
          ctx.beginPath();
          ctx.moveTo(ptA.x, ptA.y);
          ctx.lineTo(ptB.x, ptB.y);
          ctx.stroke();
        }

        const head = pointOnBranch(br, p.t);
        const glow = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, p.boost ? 16 : 12);
        glow.addColorStop(0, accent);
        glow.addColorStop(1, `rgba(${br.target.glowRgba}, 0)`);
        ctx.globalAlpha = geo.compact ? 0.25 : 0.85;
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(head.x, head.y, p.boost ? 16 : 12, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = geo.compact ? 0.35 : 1;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(head.x, head.y, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 5. Металлический ГРЩ с вольтметром и автоматами
    drawSwitchboard(geo, isLight, tSec);

    // 6. 4 псевдореальных объёмных устройства + подписи справа
    geo.branches.forEach((br, idx) => {
      const isHot = hoveredBranch === idx;
      drawEquipmentUnit(br, isLight, isHot, tSec);

      if (!geo.compact) {
        ctx.save();
        ctx.fillStyle = isLight ? '#0b172a' : '#f1f5f9';
        ctx.font = '800 10.5px "Manrope", sans-serif';
        ctx.fillText(br.target.label, br.endX + 36, br.endY - 3);

        ctx.fillStyle = isLight ? '#556c87' : '#8aa5c4';
        ctx.font = '600 9.5px "JetBrains Mono", monospace';
        ctx.fillText(br.target.sub, br.endX + 36, br.endY + 12);
        ctx.restore();
      }
    });

    ctx.restore();

    // Плавный переход в фон страницы внизу
    const fade = ctx.createLinearGradient(0, height - 56, 0, height);
    fade.addColorStop(0, isLight ? 'rgba(244, 247, 251, 0)' : 'rgba(6, 14, 26, 0)');
    fade.addColorStop(1, isLight ? 'rgba(244, 247, 251, 0.96)' : 'rgba(6, 14, 26, 0.96)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, height - 56, width, 56);
  };

  requestAnimationFrame(draw);
})();
