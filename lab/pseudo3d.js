/* ==========================================================================
   Energy Control Lab — Интерактивный псевдо-3D (2.5D изометрия) движок
   4 живые инженерные сцены на чистом Retina Canvas:
     1. Псевдо-3D Вентиляция и баланс воздуха (Кухня / Киберклуб / Цех)
     2. Псевдо-3D Холодильная камера и выносной конденсатор (Холод)
     3. Псевдо-3D Котельная, бойлер ГВС и коллектор (Вода и тепло)
     4. Псевдо-3D Серверная стойка 42U, видеонаблюдение и ОПС (Слаботочка)
   ========================================================================== */
(() => {
  'use strict';

  const isLightTheme = () => document.documentElement.getAttribute('data-theme') === 'light';

  // Вспомогательная изометрическая проекция с 3D-параллаксом от курсора
  function createIso(ox, oy, scale, tiltX = 0, tiltY = 0) {
    const cosA = 0.8660254; // cos(30°)
    const sinA = 0.5 + tiltY * 0.06;
    const skew = tiltX * 0.08;
    return (x, y, z = 0) => ({
      x: ox + (x - y) * cosA * scale + z * skew * scale,
      y: oy + (x + y) * sinA * scale - z * scale
    });
  }

  // Рисование 3D-параллелепипеда в изометрии (верхняя, левая, правая грани + рёбра)
  function drawIsoBox(ctx, proj, x, y, z, dx, dy, dz, colors, alpha = 1) {
    const p000 = proj(x, y, z);
    const p100 = proj(x + dx, y, z);
    const p110 = proj(x + dx, y + dy, z);
    const p010 = proj(x, y + dy, z);
    const p001 = proj(x, y, z + dz);
    const p101 = proj(x + dx, y, z + dz);
    const p111 = proj(x + dx, y + dy, z + dz);
    const p011 = proj(x, y + dy, z + dz);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineJoin = 'round';

    // Левая видимая грань (y + dy)
    ctx.beginPath();
    ctx.moveTo(p010.x, p010.y);
    ctx.lineTo(p110.x, p110.y);
    ctx.lineTo(p111.x, p111.y);
    ctx.lineTo(p011.x, p011.y);
    ctx.closePath();
    ctx.fillStyle = colors.left;
    ctx.fill();
    if (colors.stroke) {
      ctx.strokeStyle = colors.stroke;
      ctx.lineWidth = colors.lw || 1;
      ctx.stroke();
    }

    // Правая видимая грань (x + dx)
    ctx.beginPath();
    ctx.moveTo(p100.x, p100.y);
    ctx.lineTo(p110.x, p110.y);
    ctx.lineTo(p111.x, p111.y);
    ctx.lineTo(p101.x, p101.y);
    ctx.closePath();
    ctx.fillStyle = colors.right;
    ctx.fill();
    if (colors.stroke) {
      ctx.strokeStyle = colors.stroke;
      ctx.lineWidth = colors.lw || 1;
      ctx.stroke();
    }

    // Верхняя грань (z + dz)
    ctx.beginPath();
    ctx.moveTo(p001.x, p001.y);
    ctx.lineTo(p101.x, p101.y);
    ctx.lineTo(p111.x, p111.y);
    ctx.lineTo(p011.x, p011.y);
    ctx.closePath();
    ctx.fillStyle = colors.top;
    ctx.fill();
    if (colors.stroke) {
      ctx.strokeStyle = colors.stroke;
      ctx.lineWidth = colors.lw || 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Рисование 3D-усечённой пирамиды (вытяжной зонт из нержавейки)
  function drawIsoHood(ctx, proj, x, y, z, dx, dy, dz, topShrink, colors) {
    const p000 = proj(x, y, z);
    const p100 = proj(x + dx, y, z);
    const p110 = proj(x + dx, y + dy, z);
    const p010 = proj(x, y + dy, z);

    const sx = dx * topShrink;
    const sy = dy * topShrink;
    const p001 = proj(x + sx, y + sy, z + dz);
    const p101 = proj(x + dx - sx, y + sy, z + dz);
    const p111 = proj(x + dx - sx, y + dy - sy, z + dz);
    const p011 = proj(x + sx, y + dy - sy, z + dz);

    ctx.save();
    ctx.lineJoin = 'round';

    // Передняя-левая грань
    ctx.beginPath();
    ctx.moveTo(p010.x, p010.y);
    ctx.lineTo(p110.x, p110.y);
    ctx.lineTo(p111.x, p111.y);
    ctx.lineTo(p011.x, p011.y);
    ctx.closePath();
    ctx.fillStyle = colors.left;
    ctx.fill();
    ctx.strokeStyle = colors.stroke;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Передняя-правая грань
    ctx.beginPath();
    ctx.moveTo(p100.x, p100.y);
    ctx.lineTo(p110.x, p110.y);
    ctx.lineTo(p111.x, p111.y);
    ctx.lineTo(p101.x, p101.y);
    ctx.closePath();
    ctx.fillStyle = colors.right;
    ctx.fill();
    ctx.stroke();

    // Верхняя площадка
    ctx.beginPath();
    ctx.moveTo(p001.x, p001.y);
    ctx.lineTo(p101.x, p101.y);
    ctx.lineTo(p111.x, p111.y);
    ctx.lineTo(p011.x, p011.y);
    ctx.closePath();
    ctx.fillStyle = colors.top;
    ctx.fill();
    ctx.stroke();

    // Тёмный низ (жироуловители)
    ctx.beginPath();
    ctx.moveTo(p010.x, p010.y);
    ctx.lineTo(p110.x, p110.y);
    ctx.lineTo(p100.x, p100.y);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  // Вращающаяся крыльчатка вентилятора в 2D/изометрии
  function drawFanWheel(ctx, cx, cy, r, angle, blades, color, bg) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.rotate(angle);
    for (let i = 0; i < blades; i++) {
      ctx.rotate((Math.PI * 2) / blades);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(r * 0.45, -r * 0.35, r * 0.84, -r * 0.08);
      ctx.quadraticCurveTo(r * 0.45, r * 0.25, 0, 0);
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
  }

  // Настройка Retina Canvas с параллаксом мыши
  function bindCanvas(canvas, onRender) {
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    const state = {
      w: 600,
      h: 400,
      dpr: Math.min(window.devicePixelRatio || 1, 2),
      tx: 0,
      ty: 0,
      curTx: 0,
      curTy: 0,
      hover: false
    };

    const resize = () => {
      const rect = canvas.parentElement.getBoundingClientRect();
      state.w = Math.max(280, Math.round(rect.width));
      state.h = Math.max(260, Math.round(rect.height));
      canvas.width = state.w * state.dpr;
      canvas.height = state.h * state.dpr;
      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    canvas.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      state.tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      state.ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
      state.hover = true;
    });
    canvas.addEventListener('mouseleave', () => {
      state.tx = 0;
      state.ty = 0;
      state.hover = false;
    });

    const loop = (now) => {
      state.curTx += (state.tx - state.curTx) * 0.08;
      state.curTy += (state.ty - state.curTy) * 0.08;
      onRender(ctx, state, now);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    return state;
  }

  /* ========================================================================
     СЦЕНА 1: ПСЕВДО-3D СИСТЕМА ВЕНТИЛЯЦИИ И БАЛАНСА ВОЗДУХА
     ======================================================================== */
  function initVent3D() {
    const canvas = document.getElementById('vent3dCanvas');
    if (!canvas) return;

    const cfg = {
      scene: 'kitchen', // kitchen | club | factory
      power: 85,        // 0..100% мощность вытяжки
      supply: true,     // приточка вкл/выкл
      heater: true,     // калорифер (зимний подогрев)
      xray: false       // рентген-режим коробов
    };

    // UI элементы управления
    const powerSlider = document.getElementById('ventPowerSlider');
    const powerVal = document.getElementById('ventPowerVal');
    const btnSupply = document.getElementById('ventToggleSupply');
    const btnHeater = document.getElementById('ventToggleHeater');
    const btnXray = document.getElementById('ventToggleXray');

    const metricTemp = document.getElementById('ventMetricTemp');
    const metricFlow = document.getElementById('ventMetricFlow');
    const metricBalance = document.getElementById('ventMetricBalance');
    const metricStatus = document.getElementById('ventMetricStatus');

    const updateTelemetry = () => {
      const p = cfg.power;
      const baseHeat = cfg.scene === 'kitchen' ? 34 : (cfg.scene === 'club' ? 30 : 32);
      const coolFactor = (p / 100) * (cfg.supply ? 13 : 6.5);
      const temp = Math.round((baseHeat - coolFactor) * 10) / 10;
      const flowM3 = Math.round((cfg.scene === 'kitchen' ? 4200 : cfg.scene === 'club' ? 5600 : 7800) * (p / 100));

      if (metricTemp) metricTemp.textContent = `+${temp.toFixed(1)} °C`;
      if (metricFlow) metricFlow.textContent = `${flowM3.toLocaleString('ru-RU')} м³/ч`;

      if (metricBalance) {
        if (!cfg.supply && p > 20) {
          metricBalance.textContent = `-${Math.round(p * 0.42)} Па · Разряжение`;
          metricBalance.style.color = '#f59e0b';
        } else if (p < 35) {
          metricBalance.textContent = 'Слабая тяга';
          metricBalance.style.color = '#ef4444';
        } else {
          metricBalance.textContent = '0 Па · Баланс OK';
          metricBalance.style.color = '#16a34a';
        }
      }

      if (metricStatus) {
        if (p < 35) {
          metricStatus.textContent = 'Застой тепла и запахов в зале — увеличьте тягу вытяжки';
        } else if (!cfg.supply) {
          metricStatus.textContent = 'Нет притока! Создаётся вакуум — воздух тянет из зала и дверей';
        } else if (cfg.heater) {
          metricStatus.textContent = 'Идеальный зимний режим: свежий воздух подогревается калорифером до +21°C';
        } else {
          metricStatus.textContent = 'Летний баланс: приток полностью компенсирует вытяжной зонт';
        }
      }
    };

    document.querySelectorAll('#ventSceneTabs .filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#ventSceneTabs .filter-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        cfg.scene = btn.dataset.vscene;
        updateTelemetry();
      });
    });

    if (powerSlider) {
      powerSlider.addEventListener('input', () => {
        cfg.power = Number(powerSlider.value);
        if (powerVal) powerVal.textContent = `${cfg.power}%`;
        updateTelemetry();
      });
    }

    const bindToggle = (btn, key, onText, offText) => {
      if (!btn) return;
      const sync = () => {
        btn.classList.toggle('active', cfg[key]);
        btn.textContent = cfg[key] ? onText : offText;
        updateTelemetry();
      };
      btn.addEventListener('click', () => {
        cfg[key] = !cfg[key];
        sync();
      });
      sync();
    };
    bindToggle(btnSupply, 'supply', 'Приточка: ВКЛ', 'Приточка: ВЫКЛ');
    bindToggle(btnHeater, 'heater', 'Калорифер (-15°→+21°): ВКЛ', 'Калорифер: ВЫКЛ (Лето)');
    bindToggle(btnXray, 'xray', 'Рентген коробов: ВКЛ', 'Рентген коробов: ВЫКЛ');

    // Частицы притока и вытяжки
    const supplyPts = Array.from({ length: 65 }, (_, i) => ({
      t: i / 65,
      lane: (Math.random() - 0.5) * 0.45,
      speed: 0.0028 + Math.random() * 0.0016
    }));
    const exhaustPts = Array.from({ length: 85 }, (_, i) => ({
      t: i / 85,
      ox: (Math.random() - 0.5) * 2.1,
      oy: (Math.random() - 0.5) * 1.4,
      speed: 0.003 + Math.random() * 0.002,
      drift: Math.random() * Math.PI * 2
    }));

    let fanAngle = 0;

    bindCanvas(canvas, (ctx, st, now) => {
      const light = isLightTheme();
      const { w, h, curTx, curTy } = st;
      const scale = Math.min(w / 14.5, h / 9.2);
      const proj = createIso(w * 0.52 + curTx * 14, h * 0.43 + curTy * 8, scale, curTx, curTy);

      // Фон
      const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
      if (light) {
        bgGrad.addColorStop(0, '#eef5fc');
        bgGrad.addColorStop(1, '#dde9f7');
      } else {
        bgGrad.addColorStop(0, '#071325');
        bgGrad.addColorStop(1, '#0b1d36');
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Изометрический пол (платформа 7x5)
      const floorCol = light
        ? { top: '#f8fbff', left: '#cbd9ea', right: '#b8cbe0', stroke: 'rgba(15,42,74,0.16)', lw: 1.1 }
        : { top: '#0e223d', left: '#0a182c', right: '#071222', stroke: 'rgba(56,189,248,0.2)', lw: 1.1 };
      drawIsoBox(ctx, proj, -3.6, -2.5, -0.35, 7.2, 5.2, 0.35, floorCol);

      // Инженерная сетка на полу
      ctx.strokeStyle = light ? 'rgba(14,134,212,0.1)' : 'rgba(56,189,248,0.08)';
      ctx.lineWidth = 1;
      for (let gx = -3; gx <= 3; gx++) {
        const a = proj(gx, -2.5, 0), b = proj(gx, 2.7, 0);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      for (let gy = -2; gy <= 2; gy++) {
        const a = proj(-3.6, gy, 0), b = proj(3.6, gy, 0);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }

      // Две задние полупрозрачные стены помещения (разрез 2.5D)
      const wallStroke = light ? 'rgba(15,42,74,0.14)' : 'rgba(125,211,252,0.16)';
      const drawWall = (p1, p2, p3, p4, fill) => {
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = wallStroke;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      };
      // Задняя-левая стена (y = -2.5)
      drawWall(
        proj(-3.6, -2.5, 0), proj(3.6, -2.5, 0), proj(3.6, -2.5, 4.1), proj(-3.6, -2.5, 4.1),
        light ? 'rgba(255,255,255,0.52)' : 'rgba(15,35,64,0.52)'
      );
      // Задняя-правая стена (x = -3.6)
      drawWall(
        proj(-3.6, -2.5, 0), proj(-3.6, 2.7, 0), proj(-3.6, 2.7, 4.1), proj(-3.6, -2.5, 4.1),
        light ? 'rgba(235,243,252,0.58)' : 'rgba(11,28,52,0.58)'
      );

      // ===== ОБОРУДОВАНИЕ ОБЪЕКТА (зависит от выбранной ниши) =====
      const steel = light
        ? { top: '#e2e8f0', left: '#94a3b8', right: '#cbd5e1', stroke: 'rgba(15,42,74,0.28)' }
        : { top: '#64748b', left: '#334155', right: '#475569', stroke: 'rgba(226,232,240,0.26)' };

      if (cfg.scene === 'kitchen') {
        // Промышленная плита из нержавейки
        drawIsoBox(ctx, proj, 0.3, -1.6, 0, 2.5, 1.5, 1.05, steel);
        // 4 горячие конфорки
        const glowPulse = 0.65 + 0.35 * Math.sin(now * 0.006);
        [[0.85, -1.2], [1.65, -1.2], [0.85, -0.55], [1.65, -0.55]].forEach(([bx, by]) => {
          const bp = proj(bx, by, 1.07);
          ctx.beginPath();
          ctx.ellipse(bp.x, bp.y, scale * 0.24, scale * 0.14, 0, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(249, 115, 22, ${glowPulse})`;
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(bp.x, bp.y, scale * 0.12, scale * 0.07, 0, 0, Math.PI * 2);
          ctx.fillStyle = '#fef08a';
          ctx.fill();
        });
        // Рабочий стол повара слева
        drawIsoBox(ctx, proj, -2.5, -1.5, 0, 1.9, 1.1, 0.95, steel);
      } else if (cfg.scene === 'club') {
        // 2 ряда игровых ПК-столов в киберклубе
        const deskCol = light
          ? { top: '#1e293b', left: '#0f172a', right: '#334155', stroke: 'rgba(56,189,248,0.45)' }
          : { top: '#1e293b', left: '#0b1324', right: '#172554', stroke: 'rgba(56,189,248,0.5)' };
        drawIsoBox(ctx, proj, -0.2, -1.7, 0, 3.1, 1.1, 0.82, deskCol);
        drawIsoBox(ctx, proj, -0.2, 0.4, 0, 3.1, 1.1, 0.82, deskCol);
        // Светящиеся мониторы + горячие системники
        [0.2, 1.0, 1.8, 2.5].forEach((mx) => {
          [-1.3, 0.8].forEach((my) => {
            drawIsoBox(ctx, proj, mx, my, 0.85, 0.45, 0.12, 0.45, {
              top: '#38bdf8', left: '#0284c7', right: '#0ea5e9', stroke: '#7dd3fc'
            });
            // Тепловой ореол от GPU
            const gp = proj(mx + 0.25, my + 0.25, 0.65);
            ctx.beginPath();
            ctx.arc(gp.x, gp.y, scale * 0.22, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(249, 115, 22, 0.16)';
            ctx.fill();
          });
        });
      } else {
        // Производственный станок / печь с ЧПУ
        const machCol = light
          ? { top: '#3b82f6', left: '#1d4ed8', right: '#2563eb', stroke: 'rgba(15,42,74,0.35)' }
          : { top: '#2563eb', left: '#1e3a8a', right: '#1d4ed8', stroke: 'rgba(147,197,253,0.4)' };
        drawIsoBox(ctx, proj, 0.2, -1.6, 0, 2.6, 1.7, 1.45, machCol);
        // Нагретый узел станка
        drawIsoBox(ctx, proj, 0.9, -1.1, 1.45, 1.1, 0.7, 0.35, {
          top: '#fb923c', left: '#ea580c', right: '#f97316', stroke: '#fed7aa'
        });
      }

      // ===== ПРИТОЧНАЯ УСТАНОВКА + КАЛОРИФЕР (СЛЕВА) =====
      const ductAlpha = cfg.xray ? 0.34 : 0.94;
      const supplyDuctCol = light
        ? { top: '#dbeafe', left: '#93c5fd', right: '#bfdbfe', stroke: 'rgba(14,134,212,0.45)' }
        : { top: '#38bdf8', left: '#0369a1', right: '#0284c7', stroke: 'rgba(186,230,253,0.45)' };

      // Корпус приточной машины с забором воздуха с улицы
      drawIsoBox(ctx, proj, -3.9, -1.7, 2.55, 1.35, 1.0, 0.95, {
        top: light ? '#e2e8f0' : '#475569',
        left: light ? '#94a3b8' : '#1e293b',
        right: light ? '#cbd5e1' : '#334155',
        stroke: light ? 'rgba(15,42,74,0.32)' : 'rgba(148,163,184,0.45)'
      }, ductAlpha);

      // Секция калорифера (светится тёплым при включённом подогреве)
      const heatCol = cfg.heater && cfg.supply
        ? { top: '#fb923c', left: '#dc2626', right: '#f97316', stroke: '#fde68a' }
        : { top: '#94a3b8', left: '#475569', right: '#64748b', stroke: '#cbd5e1' };
      drawIsoBox(ctx, proj, -2.55, -1.62, 2.62, 0.55, 0.84, 0.8, heatCol, cfg.xray ? 0.65 : 0.95);

      // Магистральный приточный воздуховод (горизонтальный короб под потолком)
      drawIsoBox(ctx, proj, -2.0, -1.5, 2.75, 1.85, 0.62, 0.54, supplyDuctCol, ductAlpha);
      // Ответвление приточки в зал с 2 диффузорами
      drawIsoBox(ctx, proj, -1.5, -0.88, 2.75, 0.62, 2.35, 0.54, supplyDuctCol, ductAlpha);
      // Решётки диффузоров вниз
      [-0.3, 0.8].forEach((dy) => {
        drawIsoBox(ctx, proj, -1.45, dy, 2.58, 0.52, 0.45, 0.17, {
          top: '#7dd3fc', left: '#0284c7', right: '#0ea5e9', stroke: '#ffffff'
        });
      });

      // ===== ВЫТЯЖНОЙ ЗОНТ И ВЫТЯЖНОЙ КАНАЛ (СПРАВА) =====
      const exhaustDuctCol = light
        ? { top: '#e2e8f0', left: '#94a3b8', right: '#cbd5e1', stroke: 'rgba(15,42,74,0.35)' }
        : { top: '#94a3b8', left: '#475569', right: '#64748b', stroke: 'rgba(226,232,240,0.4)' };

      // Объёмный вытяжной зонт из нержавейки над горячей зоной
      drawIsoHood(ctx, proj, 0.15, -1.75, 2.15, 2.75, 1.75, 0.72, 0.34, {
        top: light ? '#f1f5f9' : '#94a3b8',
        left: light ? '#94a3b8' : '#334155',
        right: light ? '#cbd5e1' : '#64748b',
        stroke: light ? 'rgba(15,42,74,0.38)' : 'rgba(226,232,240,0.45)'
      });

      // Вертикальный вытяжной воздуховод из зонта вверх + горизонтальный выброс на улицу
      drawIsoBox(ctx, proj, 1.12, -1.18, 2.87, 0.78, 0.62, 1.08, exhaustDuctCol, ductAlpha);
      drawIsoBox(ctx, proj, 1.12, -1.18, 3.45, 2.45, 0.62, 0.54, exhaustDuctCol, ductAlpha);

      // Фланцы (рёбра стыков коробов)
      [1.8, 2.6].forEach((fx) => {
        drawIsoBox(ctx, proj, fx, -1.24, 3.40, 0.08, 0.74, 0.64, {
          top: '#ffffff', left: '#64748b', right: '#94a3b8', stroke: 'rgba(15,42,74,0.3)'
        });
      });

      // Дымосос / вытяжной вентилятор-улитка на выходе
      drawIsoBox(ctx, proj, 3.35, -1.32, 3.25, 0.72, 0.88, 0.92, {
        top: '#38bdf8', left: '#0369a1', right: '#0284c7', stroke: '#bae6fd'
      }, 0.94);

      // Вращающиеся крыльчатки вентиляторов
      const rotSpeed = 0.02 + (cfg.power / 100) * 0.16;
      fanAngle += rotSpeed;
      const exFanPos = proj(3.75, -0.88, 3.72);
      drawFanWheel(ctx, exFanPos.x, exFanPos.y, scale * 0.36, fanAngle, 6, '#e0f2fe', '#0c4a6e');

      const supFanPos = proj(-3.2, -1.2, 3.05);
      drawFanWheel(
        ctx,
        supFanPos.x,
        supFanPos.y,
        scale * 0.34,
        cfg.supply ? fanAngle * 0.9 : 0,
        5,
        cfg.supply ? '#7dd3fc' : '#64748b',
        '#0f172a'
      );

      // ===== ОБЛАКО ДУХОТЫ / ДЫМА ПРИ СЛАБОЙ ТЯГЕ ИЛИ ВЫКЛ ПРИТОЧКЕ =====
      const smokeIntensity = Math.max(0, (55 - cfg.power) / 55) + (!cfg.supply && cfg.power > 20 ? 0.32 : 0);
      if (smokeIntensity > 0.04) {
        const sp = proj(0.6, 0.4, 2.1);
        const sg = ctx.createRadialGradient(sp.x, sp.y, scale * 0.3, sp.x, sp.y, scale * 3.1);
        sg.addColorStop(0, `rgba(249, 115, 22, ${Math.min(0.42, smokeIntensity * 0.42)})`);
        sg.addColorStop(0.6, `rgba(148, 163, 184, ${Math.min(0.28, smokeIntensity * 0.25)})`);
        sg.addColorStop(1, 'rgba(148, 163, 184, 0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, scale * 3.1, 0, Math.PI * 2);
        ctx.fill();
      }

      // ===== ФИЗИКА ЧАСТИЦ ПРИТОЧНОГО ВОЗДУХА =====
      if (cfg.supply) {
        supplyPts.forEach((pt) => {
          pt.t += pt.speed * (0.45 + (cfg.power / 100) * 0.85);
          if (pt.t > 1) pt.t = 0;

          let wx, wy, wz, col;
          if (pt.t < 0.25) {
            // Забор с улицы -> калорифер
            const k = pt.t / 0.25;
            wx = -4.2 + k * 2.0;
            wy = -1.2 + pt.lane * 0.35;
            wz = 3.0;
            col = cfg.heater ? '#38bdf8' : '#0ea5e9';
          } else if (pt.t < 0.55) {
            // Движение по приточному каналу к диффузорам
            const k = (pt.t - 0.25) / 0.30;
            wx = -1.2 + pt.lane * 0.25;
            wy = -1.2 + k * 2.3;
            wz = 3.0;
            col = cfg.heater ? '#2dd4bf' : '#38bdf8';
          } else {
            // Мягкий поток свежего воздуха из диффузора вниз в помещение
            const k = (pt.t - 0.55) / 0.45;
            wx = -1.2 + k * 1.4 + Math.sin(k * 5 + pt.lane * 6) * 0.25;
            wy = (pt.lane > 0 ? 0.9 : -0.1) + Math.cos(k * 4) * 0.2;
            wz = 2.55 - k * 1.65;
            col = cfg.heater ? '#34d399' : '#38bdf8';
          }

          const p2d = proj(wx, wy, wz);
          const alpha = pt.t > 0.88 ? (1 - pt.t) / 0.12 : (pt.t < 0.08 ? pt.t / 0.08 : 0.9);
          ctx.beginPath();
          ctx.arc(p2d.x, p2d.y, cfg.xray ? 3.2 : 2.6, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.globalAlpha = Math.max(0.1, alpha);
          ctx.fill();
          ctx.globalAlpha = 1;
        });
      }

      // ===== ФИЗИКА ЧАСТИЦ ВЫТЯЖКИ (ТЕПЛО / ПАР -> ЗОНТ -> ВЫБРОС) =====
      const pull = cfg.power / 100;
      exhaustPts.forEach((pt) => {
        pt.t += pt.speed * (0.28 + pull * 1.15);
        if (pt.t > 1) pt.t = 0;

        let wx, wy, wz, col, r = 2.6;
        if (pt.t < 0.45) {
          // Подъём тёплого воздуха от плиты/ПК/станка к зонту
          const k = pt.t / 0.45;
          if (pull >= 0.35) {
            // Уверенно затягивается к центру зонта
            wx = 1.5 + pt.ox * (1 - k * 0.72);
            wy = -0.85 + pt.oy * (1 - k * 0.72);
            wz = 1.05 + k * 1.25;
            col = '#fb923c';
          } else {
            // Слабая тяга — расползается по помещению в зал!
            wx = 1.5 + pt.ox - k * 2.4;
            wy = -0.85 + pt.oy + k * 2.1;
            wz = 1.05 + k * 1.45 + Math.sin(now * 0.002 + pt.drift) * 0.15;
            col = '#f97316';
            r = 3.6;
          }
        } else if (pull >= 0.35 && pt.t < 0.68) {
          // Подъём вверх по вертикальному коробу из нержавейки
          const k = (pt.t - 0.45) / 0.23;
          wx = 1.5 + pt.ox * 0.15;
          wy = -0.88 + pt.oy * 0.12;
          wz = 2.3 + k * 1.4;
          col = '#f59e0b';
        } else if (pull >= 0.35) {
          // Выброс по горизонтальному коробу через дымосос наружу
          const k = (pt.t - 0.68) / 0.32;
          wx = 1.5 + k * 2.85;
          wy = -0.88 + pt.oy * 0.12;
          wz = 3.72;
          col = '#fbbf24';
        } else {
          // Клубится под потолком при отключенной вытяжке
          const k = (pt.t - 0.45) / 0.55;
          wx = -0.9 + Math.cos(k * 4 + pt.drift) * 1.5;
          wy = 1.1 + Math.sin(k * 3 + pt.drift) * 1.1;
          wz = 2.4 + Math.sin(k * 6) * 0.25;
          col = '#ef4444';
          r = 4;
        }

        const p2d = proj(wx, wy, wz);
        const alpha = pt.t > 0.9 ? (1 - pt.t) / 0.1 : 0.88;
        ctx.beginPath();
        ctx.arc(p2d.x, p2d.y, r, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.globalAlpha = Math.max(0.08, alpha);
        ctx.fill();
        ctx.globalAlpha = 1;
      });

      // Аккуратные инженерные выноски прямо на 3D-сцене
      const drawTag = (tx, ty, tz, text, accent) => {
        const p = proj(tx, ty, tz);
        ctx.save();
        ctx.font = '700 10.5px "JetBrains Mono", monospace';
        const tw = ctx.measureText(text).width + 14;
        ctx.fillStyle = light ? 'rgba(255,255,255,0.92)' : 'rgba(7,19,38,0.86)';
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(p.x - tw / 2, p.y - 12, tw, 22, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = light ? '#0f2544' : '#f1f5f9';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, p.x, p.y - 1);
        ctx.restore();
      };

      if (w > 460) {
        drawTag(-2.3, -1.2, 3.85, cfg.heater ? 'КАЛОРИФЕР +21°C' : 'ПРИТОК', '#0ea5e9');
        drawTag(1.5, -0.9, 1.95, cfg.scene === 'kitchen' ? 'ЗОНТ НЕРЖАВЕЙКА' : 'ВЫТЯЖКА', '#f59e0b');
        drawTag(3.7, -0.9, 4.45, `ДЫМОСОС ${cfg.power}%`, '#38bdf8');
      }
    });

    updateTelemetry();
  }

  /* ========================================================================
     СЦЕНА 2: ПСЕВДО-3D ХОЛОДИЛЬНАЯ КАМЕРА И ЧИЛЛЕР
     ======================================================================== */
  function initCold3D() {
    const canvas = document.getElementById('cold3dCanvas');
    if (!canvas) return;

    let mode = 'freeze'; // freeze (-18°C) | chill (+4°C)
    const badge = document.getElementById('cold3dBadge');
    const toggleBtn = document.getElementById('cold3dToggle');

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        mode = mode === 'freeze' ? 'chill' : 'freeze';
        toggleBtn.textContent = mode === 'freeze' ? 'Режим: Морозилка -18°C' : 'Режим: Охлаждение +4°C';
        if (badge) badge.textContent = mode === 'freeze' ? '-18.0 °C · ШОК/ХРАНЕНИЕ' : '+4.0 °C · КАМЕРА HORECA';
      });
    }

    const coldPts = Array.from({ length: 42 }, (_, i) => ({ t: i / 42, y: (Math.random() - 0.5) * 1.4 }));
    const freonPts = Array.from({ length: 18 }, (_, i) => ({ t: i / 18 }));
    let fanA = 0;

    bindCanvas(canvas, (ctx, st) => {
      const light = isLightTheme();
      const { w, h, curTx, curTy } = st;
      const scale = Math.min(w / 9.2, h / 6.8);
      const proj = createIso(w * 0.48 + curTx * 10, h * 0.52 + curTy * 6, scale, curTx, curTy);

      ctx.fillStyle = light ? '#eef5fc' : '#071426';
      ctx.fillRect(0, 0, w, h);

      // Основание
      drawIsoBox(ctx, proj, -2.8, -1.8, -0.25, 5.8, 3.6, 0.25,
        light ? { top: '#f8fbff', left: '#cbd5e1', right: '#dbe6f3', stroke: 'rgba(15,42,74,0.16)' }
              : { top: '#0e223d', left: '#081529', right: '#0b1b33', stroke: 'rgba(56,189,248,0.2)' });

      // Сэндвич-камера (с полупрозрачной передней стенкой — рентген-эффект)
      const camCol = light
        ? { top: '#f1f5f9', left: 'rgba(186,230,253,0.42)', right: 'rgba(224,242,254,0.48)', stroke: 'rgba(14,134,212,0.5)' }
        : { top: '#334155', left: 'rgba(14,116,144,0.34)', right: 'rgba(8,145,178,0.28)', stroke: 'rgba(56,189,248,0.55)' };

      // Стеллажи внутри камеры (рисуем до полупрозрачного корпуса)
      drawIsoBox(ctx, proj, -2.2, -1.1, 0, 1.3, 0.7, 1.5, {
        top: '#94a3b8', left: '#475569', right: '#64748b', stroke: 'rgba(255,255,255,0.2)'
      });
      // Воздухоохладитель внутри камеры под потолком
      drawIsoBox(ctx, proj, -0.6, -1.3, 1.7, 1.3, 0.55, 0.55, {
        top: '#e0f2fe', left: '#0284c7', right: '#38bdf8', stroke: '#ffffff'
      });

      // Вентиляторы воздухоохладителя
      fanA += mode === 'freeze' ? 0.16 : 0.09;
      [-0.25, 0.3].forEach((fx) => {
        const fp = proj(fx, -0.75, 1.96);
        drawFanWheel(ctx, fp.x, fp.y, scale * 0.22, fanA, 5, '#bae6fd', '#0c4a6e');
      });

      // Частицы холодного воздуха внутри камеры
      const colCold = mode === 'freeze' ? '#38bdf8' : '#2dd4bf';
      coldPts.forEach((pt) => {
        pt.t += mode === 'freeze' ? 0.008 : 0.0045;
        if (pt.t > 1) pt.t = 0;
        const wx = -0.3 - pt.t * 1.8;
        const wy = -0.6 + pt.t * 1.7 + pt.y * 0.35;
        const wz = 1.9 - Math.sin(pt.t * Math.PI) * 1.1;
        const p2d = proj(wx, wy, wz);
        ctx.beginPath();
        ctx.arc(p2d.x, p2d.y, 2.3, 0, Math.PI * 2);
        ctx.fillStyle = colCold;
        ctx.globalAlpha = Math.sin(pt.t * Math.PI);
        ctx.fill();
        ctx.globalAlpha = 1;
      });

      // Полупрозрачный корпус камеры поверх
      drawIsoBox(ctx, proj, -2.5, -1.45, 0, 3.4, 2.6, 2.4, camCol, 0.55);

      // Медная фреоновая трасса (подача + обратка) к наружному конденсатору
      const pipeA = [proj(0.9, -1.0, 1.9), proj(1.9, -1.0, 1.9), proj(1.9, -0.5, 0.9)];
      const pipeB = [proj(0.9, -0.7, 1.7), proj(2.2, -0.7, 1.7), proj(2.2, -0.2, 0.9)];

      const drawPipe = (pts, stroke) => {
        ctx.beginPath();
        pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 3.2;
        ctx.lineJoin = 'round';
        ctx.stroke();
      };
      drawPipe(pipeA, '#0ea5e9');
      drawPipe(pipeB, '#f97316');

      // Бегущий фреон по трубкам
      freonPts.forEach((fp) => {
        fp.t = (fp.t + 0.007) % 1;
        const seg = fp.t < 0.5 ? 0 : 1;
        const k = (fp.t % 0.5) * 2;
        const pa = {
          x: pipeA[seg].x + (pipeA[seg + 1].x - pipeA[seg].x) * k,
          y: pipeA[seg].y + (pipeA[seg + 1].y - pipeA[seg].y) * k
        };
        ctx.beginPath(); ctx.arc(pa.x, pa.y, 2.8, 0, Math.PI * 2); ctx.fillStyle = '#e0f2fe'; ctx.fill();

        const rev = 1 - fp.t;
        const segB = rev < 0.5 ? 0 : 1;
        const kB = (rev % 0.5) * 2;
        const pb = {
          x: pipeB[segB].x + (pipeB[segB + 1].x - pipeB[segB].x) * kB,
          y: pipeB[segB].y + (pipeB[segB + 1].y - pipeB[segB].y) * kB
        };
        ctx.beginPath(); ctx.arc(pb.x, pb.y, 2.8, 0, Math.PI * 2); ctx.fillStyle = '#fed7aa'; ctx.fill();
      });

      // Выносной конденсатор / чиллер справа
      drawIsoBox(ctx, proj, 1.55, -0.8, 0, 1.15, 1.5, 1.35, {
        top: light ? '#e2e8f0' : '#475569',
        left: light ? '#94a3b8' : '#1e293b',
        right: light ? '#cbd5e1' : '#334155',
        stroke: light ? 'rgba(15,42,74,0.35)' : 'rgba(148,163,184,0.45)'
      });
      const condFan = proj(2.12, -0.05, 1.38);
      drawFanWheel(ctx, condFan.x, condFan.y, scale * 0.42, -fanA * 1.1, 6, '#7dd3fc', '#0f172a');
    });
  }

  /* ========================================================================
     СЦЕНА 3: ПСЕВДО-3D КОТЕЛЬНАЯ, БОЙЛЕР ГВС И НАСОСЫ
     ======================================================================== */
  function initBoiler3D() {
    const canvas = document.getElementById('boiler3dCanvas');
    if (!canvas) return;

    let peak = false;
    const badge = document.getElementById('boiler3dBadge');
    const toggleBtn = document.getElementById('boiler3dToggle');

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        peak = !peak;
        toggleBtn.textContent = peak ? 'Нагрузка: Пик (2 насоса)' : 'Нагрузка: Штатный режим';
        if (badge) badge.textContent = peak ? '+76 °C · ОСН + РЕЗЕРВ' : '+65 °C · ГВС СТАБИЛЬНО';
      });
    }

    const flowPts = Array.from({ length: 24 }, (_, i) => ({ t: i / 24 }));

    bindCanvas(canvas, (ctx, st, now) => {
      const light = isLightTheme();
      const { w, h, curTx, curTy } = st;
      const scale = Math.min(w / 9.2, h / 6.8);
      const proj = createIso(w * 0.5 + curTx * 10, h * 0.54 + curTy * 6, scale, curTx, curTy);

      ctx.fillStyle = light ? '#eef5fc' : '#071426';
      ctx.fillRect(0, 0, w, h);

      // Пол котельной
      drawIsoBox(ctx, proj, -2.7, -1.7, -0.25, 5.4, 3.4, 0.25,
        light ? { top: '#f8fbff', left: '#cbd5e1', right: '#dbe6f3', stroke: 'rgba(15,42,74,0.16)' }
              : { top: '#0e223d', left: '#081529', right: '#0b1b33', stroke: 'rgba(56,189,248,0.2)' });

      // Котёл (слева)
      drawIsoBox(ctx, proj, -2.2, -1.0, 0, 1.35, 1.25, 2.25, {
        top: light ? '#f1f5f9' : '#475569',
        left: light ? '#94a3b8' : '#1e293b',
        right: light ? '#cbd5e1' : '#334155',
        stroke: light ? 'rgba(15,42,74,0.35)' : 'rgba(148,163,184,0.45)'
      });
      // Смотровое окошко пламени в котле
      const flameP = proj(-1.5, 0.28, 0.95);
      const flicker = 0.72 + 0.28 * Math.sin(now * (peak ? 0.018 : 0.01));
      ctx.beginPath();
      ctx.arc(flameP.x, flameP.y, scale * (peak ? 0.34 : 0.26), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(239, 68, 68, ${flicker})`;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(flameP.x, flameP.y, scale * 0.14, 0, Math.PI * 2);
      ctx.fillStyle = '#fef08a';
      ctx.fill();

      // Бойлер косвенного нагрева (по центру) с видимым термо-градиентом воды
      drawIsoBox(ctx, proj, -0.15, -1.1, 0, 1.2, 1.2, 2.45, {
        top: '#fb7185',
        left: '#dc2626',
        right: '#0284c7',
        stroke: 'rgba(255,255,255,0.4)'
      }, 0.88);
      // Индикатор уровня горячей воды на передней грани бойлера
      const bTop = proj(0.45, 0.12, 2.15);
      const bBot = proj(0.45, 0.12, 0.35);
      const tg = ctx.createLinearGradient(bTop.x, bTop.y, bBot.x, bBot.y);
      tg.addColorStop(0, '#ef4444');
      tg.addColorStop(peak ? 0.72 : 0.52, '#f97316');
      tg.addColorStop(1, '#0ea5e9');
      ctx.strokeStyle = tg;
      ctx.lineWidth = scale * 0.24;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(bTop.x, bTop.y); ctx.lineTo(bBot.x, bBot.y); ctx.stroke();

      // Коллекторная гребёнка + 2 насоса справа
      drawIsoBox(ctx, proj, 1.45, -1.0, 0.95, 1.1, 1.7, 0.28, {
        top: '#f59e0b', left: '#b45309', right: '#d97706', stroke: '#fde68a'
      });
      // Насос 1 (всегда активен) и Насос 2 (резерв, включается в пик)
      const p1 = proj(1.85, -0.5, 0.55);
      const p2 = proj(1.85, 0.25, 0.55);
      const drawPump = (pt, active) => {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, scale * 0.26, 0, Math.PI * 2);
        ctx.fillStyle = active ? '#16a34a' : '#475569';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
        if (active) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, scale * (0.34 + 0.08 * Math.sin(now * 0.01)), 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(34,197,94,0.45)';
          ctx.stroke();
        }
      };
      drawPump(p1, true);
      drawPump(p2, peak);

      // Трубы подачи (горячая красная) и обратки (синяя)
      const hotLine = [proj(-0.85, -0.5, 2.0), proj(-0.15, -0.5, 2.0), proj(1.05, -0.5, 2.0), proj(1.9, -0.5, 1.25)];
      const coldLine = [proj(1.9, 0.25, 0.55), proj(1.05, 0.25, 0.55), proj(-0.85, 0.25, 0.55)];

      const strokePoly = (arr, col) => {
        ctx.beginPath();
        arr.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.strokeStyle = col;
        ctx.lineWidth = 3.5;
        ctx.lineJoin = 'round';
        ctx.stroke();
      };
      strokePoly(hotLine, '#ef4444');
      strokePoly(coldLine, '#0ea5e9');

      // Бегущие потоки воды по трубам
      const spd = peak ? 0.012 : 0.0065;
      flowPts.forEach((fp) => {
        fp.t = (fp.t + spd) % 1;
        const sH = Math.min(2, Math.floor(fp.t * 3));
        const kH = (fp.t * 3) - sH;
        const hp = {
          x: hotLine[sH].x + (hotLine[sH + 1].x - hotLine[sH].x) * kH,
          y: hotLine[sH].y + (hotLine[sH + 1].y - hotLine[sH].y) * kH
        };
        ctx.beginPath(); ctx.arc(hp.x, hp.y, 3, 0, Math.PI * 2); ctx.fillStyle = '#fef08a'; ctx.fill();

        const sC = Math.min(1, Math.floor(fp.t * 2));
        const kC = (fp.t * 2) - sC;
        const cp = {
          x: coldLine[sC].x + (coldLine[sC + 1].x - coldLine[sC].x) * kC,
          y: coldLine[sC].y + (coldLine[sC + 1].y - coldLine[sC].y) * kC
        };
        ctx.beginPath(); ctx.arc(cp.x, cp.y, 2.8, 0, Math.PI * 2); ctx.fillStyle = '#bae6fd'; ctx.fill();
      });
    });
  }

  /* ========================================================================
     СЦЕНА 4: ПСЕВДО-3D СЕРВЕРНАЯ СТОЙКА 42U, КАМЕРА И ОПС
     ======================================================================== */
  function initWeak3D() {
    const canvas = document.getElementById('weak3dCanvas');
    if (!canvas) return;

    let alarm = false;
    const badge = document.getElementById('weak3dBadge');
    const toggleBtn = document.getElementById('weak3dToggle');

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        alarm = !alarm;
        toggleBtn.textContent = alarm ? 'Сбросить тест ОПС' : 'Тест тревоги ОПС / СОУЭ';
        if (badge) {
          badge.textContent = alarm ? 'ТРЕВОГА ОПС · СКУД ОТКРЫТ' : 'СЕТЬ 10 Гбит/с · ОПС НОРМА';
          badge.style.color = alarm ? '#ef4444' : '';
        }
      });
    }

    const packets = Array.from({ length: 16 }, (_, i) => ({ t: i / 16 }));

    bindCanvas(canvas, (ctx, st, now) => {
      const light = isLightTheme();
      const { w, h, curTx, curTy } = st;
      const scale = Math.min(w / 9.2, h / 6.8);
      const proj = createIso(w * 0.5 + curTx * 10, h * 0.56 + curTy * 6, scale, curTx, curTy);

      ctx.fillStyle = light ? '#eef5fc' : '#071426';
      ctx.fillRect(0, 0, w, h);

      // Пол серверной
      drawIsoBox(ctx, proj, -2.7, -1.7, -0.25, 5.4, 3.4, 0.25,
        light ? { top: '#f8fbff', left: '#cbd5e1', right: '#dbe6f3', stroke: 'rgba(15,42,74,0.16)' }
              : { top: '#0e223d', left: '#081529', right: '#0b1b33', stroke: 'rgba(56,189,248,0.2)' });

      // Серверный шкаф 42U (слева)
      drawIsoBox(ctx, proj, -2.1, -0.9, 0, 1.3, 1.2, 2.7, {
        top: '#1e293b', left: '#0f172a', right: '#1e293b', stroke: 'rgba(56,189,248,0.45)'
      });

      // Юниты и живые мигающие LED-индикаторы внутри стойки
      for (let u = 0; u < 7; u++) {
        const uz = 0.35 + u * 0.32;
        const pL = proj(-1.98, 0.31, uz);
        const pR = proj(-0.92, 0.31, uz);
        ctx.strokeStyle = 'rgba(148,163,184,0.35)';
        ctx.lineWidth = scale * 0.14;
        ctx.beginPath(); ctx.moveTo(pL.x, pL.y); ctx.lineTo(pR.x, pR.y); ctx.stroke();

        // Мигающие LED
        for (let d = 0; d < 4; d++) {
          const k = 0.18 + d * 0.2;
          const lx = pL.x + (pR.x - pL.x) * k;
          const ly = pL.y + (pR.y - pL.y) * k;
          const blink = Math.sin(now * 0.008 + u * 2.1 + d * 1.7) > -0.1;
          ctx.beginPath();
          ctx.arc(lx, ly, 2.3, 0, Math.PI * 2);
          ctx.fillStyle = alarm && u === 6 ? '#ef4444' : (blink ? (d === 0 ? '#22c55e' : '#38bdf8') : '#334155');
          ctx.fill();
        }
      }

      // Кабель-канал (лоток) от стойки к камере и датчику ОПС
      const pathCam = [proj(-1.45, -0.3, 2.7), proj(-1.45, -0.3, 3.1), proj(1.6, -1.2, 3.1)];
      const pathOps = [proj(-1.45, -0.3, 3.1), proj(1.5, 0.8, 3.1)];

      const drawTray = (pts, col) => {
        ctx.beginPath();
        pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.6;
        ctx.stroke();
      };
      drawTray(pathCam, 'rgba(56,189,248,0.55)');
      drawTray(pathOps, alarm ? 'rgba(239,68,68,0.85)' : 'rgba(245,158,11,0.55)');

      // Пакеты данных по кабелям
      packets.forEach((pk) => {
        pk.t = (pk.t + (alarm ? 0.015 : 0.008)) % 1;
        const p1 = pathCam[1], p2 = pathCam[2];
        ctx.beginPath();
        ctx.arc(p1.x + (p2.x - p1.x) * pk.t, p1.y + (p2.y - p1.y) * pk.t, 2.6, 0, Math.PI * 2);
        ctx.fillStyle = '#38bdf8';
        ctx.fill();

        const o1 = pathOps[0], o2 = pathOps[1];
        const rt = alarm ? 1 - pk.t : pk.t;
        ctx.beginPath();
        ctx.arc(o1.x + (o2.x - o1.x) * rt, o1.y + (o2.y - o1.y) * rt, 2.8, 0, Math.PI * 2);
        ctx.fillStyle = alarm ? '#ef4444' : '#fbbf24';
        ctx.fill();
      });

      // Купольная камера видеонаблюдения + сканирующий 3D-конус обзора
      const camPos = proj(1.6, -1.2, 3.05);
      const sweep = Math.sin(now * 0.0018) * 0.45;
      const coneL = proj(0.2 + sweep, -0.2, 0.1);
      const coneR = proj(1.4 + sweep, 1.0, 0.1);
      const cg = ctx.createLinearGradient(camPos.x, camPos.y, (coneL.x + coneR.x) / 2, (coneL.y + coneR.y) / 2);
      cg.addColorStop(0, 'rgba(56,189,248,0.28)');
      cg.addColorStop(1, 'rgba(56,189,248,0)');
      ctx.beginPath();
      ctx.moveTo(camPos.x, camPos.y);
      ctx.lineTo(coneL.x, coneL.y);
      ctx.lineTo(coneR.x, coneR.y);
      ctx.closePath();
      ctx.fillStyle = cg;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(camPos.x, camPos.y, scale * 0.22, 0, Math.PI * 2);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Датчик дыма ОПС и звуковые волны СОУЭ
      const opsPos = proj(1.5, 0.8, 3.05);
      if (alarm) {
        for (let r = 0; r < 3; r++) {
          const rad = ((now * 0.05 + r * 24) % 72);
          ctx.beginPath();
          ctx.arc(opsPos.x, opsPos.y, rad, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(239, 68, 68, ${Math.max(0, 1 - rad / 72)})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
      ctx.beginPath();
      ctx.arc(opsPos.x, opsPos.y, scale * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = alarm ? '#ef4444' : '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = alarm ? '#fecaca' : '#f59e0b';
      ctx.lineWidth = 2;
      ctx.stroke();
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initVent3D();
    initCold3D();
    initBoiler3D();
    initWeak3D();
  });
})();
