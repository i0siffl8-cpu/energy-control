// Чистый 3D WebGL-фон для Hero Energy Control
// Трёхмерная инженерная 3D-матрица узлов и связей с мягкими световыми импульсами энергии
// и плавным 3D-параллаксом. Адаптируется под светлую и тёмную тему в реальном времени.

(() => {
  const canvas = document.getElementById('heroWebgl');
  if (!canvas) return;

  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, powerPreference: 'low-power' })
    || canvas.getContext('experimental-webgl', { alpha: true, antialias: true });
  if (!gl) return;

  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const heroSection = canvas.closest('.hero') || canvas.parentElement;

  // Шейдер для 3D-линий связей (с глубинным затуханием и плавным импульсом по рёбрам)
  const lineVS = `
    attribute vec3 a_pos;
    attribute float a_alpha;
    uniform mat4 u_mvp;
    varying float v_alpha;
    varying float v_depth;
    void main() {
      vec4 clip = u_mvp * vec4(a_pos, 1.0);
      gl_Position = clip;
      v_depth = clamp((clip.z / max(clip.w, 0.001)) * 0.5 + 0.5, 0.0, 1.0);
      v_alpha = a_alpha;
    }
  `;

  const lineFS = `
    precision mediump float;
    uniform vec3 u_color;
    uniform float u_opacity;
    varying float v_alpha;
    varying float v_depth;
    void main() {
      float depthFade = mix(1.0, 0.25, v_depth);
      gl_FragColor = vec4(u_color, v_alpha * u_opacity * depthFade);
    }
  `;

  // Шейдер для 3D-узлов и бегущих световых импульсов (мягкие круглые точки)
  const pointVS = `
    attribute vec3 a_pos;
    attribute float a_size;
    attribute float a_alpha;
    uniform mat4 u_mvp;
    uniform float u_dpr;
    varying float v_alpha;
    void main() {
      vec4 clip = u_mvp * vec4(a_pos, 1.0);
      gl_Position = clip;
      float persp = 2.6 / max(clip.w, 0.4);
      gl_PointSize = clamp(a_size * persp * u_dpr, 2.0, 26.0);
      v_alpha = a_alpha;
    }
  `;

  const pointFS = `
    precision mediump float;
    uniform vec3 u_color;
    uniform float u_opacity;
    varying float v_alpha;
    void main() {
      vec2 c = gl_PointCoord - 0.5;
      float r = length(c);
      if (r > 0.5) discard;
      float soft = smoothstep(0.5, 0.06, r);
      gl_FragColor = vec4(u_color, soft * v_alpha * u_opacity);
    }
  `;

  const makeProg = (vsSrc, fsSrc) => {
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
    };
    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null;
  };

  const progLine = makeProg(lineVS, lineFS);
  const progPoint = makeProg(pointVS, pointFS);
  if (!progLine || !progPoint) return;

  // Генерируем 3D-матрицу инженерных узлов (трёхмерная архитектурная решётка 6×4×3 с мягкой органикой)
  const nodes = [];
  const nx = 6, ny = 4, nz = 3;
  const spX = 0.62, spY = 0.56, spZ = 0.58;
  for (let ix = 0; ix < nx; ix++) {
    for (let iy = 0; iy < ny; iy++) {
      for (let iz = 0; iz < nz; iz++) {
        // Делаем форму чуть более воздушной и асимметричной (инженерный кластер)
        const bx = (ix - (nx - 1) / 2) * spX;
        const by = (iy - (ny - 1) / 2) * spY;
        const bz = (iz - (nz - 1) / 2) * spZ;
        const seed = ix * 17.3 + iy * 31.7 + iz * 47.1;
        const jx = Math.sin(seed) * 0.14;
        const jy = Math.cos(seed * 1.3) * 0.12;
        const jz = Math.sin(seed * 0.7) * 0.14;
        nodes.push({
          bx: bx + jx,
          by: by + jy,
          bz: bz + jz,
          x: bx + jx,
          y: by + jy,
          z: bz + jz,
          phase: seed
        });
      }
    }
  }

  // Строим рёбра между соседними 3D-узлами
  const edges = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const d = Math.hypot(
        nodes[i].bx - nodes[j].bx,
        nodes[i].by - nodes[j].by,
        nodes[i].bz - nodes[j].bz
      );
      if (d < 0.78) {
        edges.push({ a: i, b: j });
      }
    }
  }

  // 18 световых импульсов энергии, плавно бегущих по рёбрам 3D-матрицы
  const sparks = [];
  for (let s = 0; s < 18; s++) {
    sparks.push({
      edge: Math.floor((s * 13) % edges.length),
      t: Math.random(),
      speed: 0.35 + (s % 5) * 0.08,
      dir: s % 2 === 0 ? 1 : -1
    });
  }

  const linePosBuf = gl.createBuffer();
  const lineAlphaBuf = gl.createBuffer();
  const ptPosBuf = gl.createBuffer();
  const ptSizeBuf = gl.createBuffer();
  const ptAlphaBuf = gl.createBuffer();

  const linePositions = new Float32Array(edges.length * 2 * 3);
  const lineAlphas = new Float32Array(edges.length * 2);
  const totalPts = nodes.length + sparks.length;
  const ptPositions = new Float32Array(totalPts * 3);
  const ptSizes = new Float32Array(totalPts);
  const ptAlphas = new Float32Array(totalPts);

  let dpr = 1;
  let width = 1;
  let height = 1;
  let isVisible = true;
  let mouseX = 0;
  let mouseY = 0;
  let smoothX = 0;
  let smoothY = 0;

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 1.8);
    const rect = canvas.getBoundingClientRect();
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
  };

  window.addEventListener('resize', resize, { passive: true });
  resize();

  if (heroSection) {
    heroSection.addEventListener('mousemove', (e) => {
      const rect = heroSection.getBoundingClientRect();
      mouseX = ((e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5) * 2;
      mouseY = ((e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5) * 2;
    }, { passive: true });

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      }, { threshold: 0.02 });
      io.observe(heroSection);
    }
  }

  // Простая 4×4 математика матриц для 3D-перспективы
  const mulMat = (a, b) => {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] =
          a[0 * 4 + r] * b[c * 4 + 0] +
          a[1 * 4 + r] * b[c * 4 + 1] +
          a[2 * 4 + r] * b[c * 4 + 2] +
          a[3 * 4 + r] * b[c * 4 + 3];
      }
    }
    return out;
  };

  const perspective = (fovRad, aspect, near, far) => {
    const f = 1.0 / Math.tan(fovRad / 2);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0
    ]);
  };

  const buildMVP = (tSec) => {
    const aspect = width / Math.max(height, 1);
    const proj = perspective(0.72, aspect, 0.1, 20.0);

    // Смещаем 3D-матрицу правее на десктопе, чтобы текст слева читался идеально чисто
    const offsetX = width > 960 ? 1.15 : 0.25;
    const offsetY = 0.04;
    const distZ = width > 960 ? -4.35 : -5.1;

    const rotY = -0.34 + tSec * 0.09 + smoothX * 0.24;
    const rotX = 0.22 + Math.sin(tSec * 0.22) * 0.05 + smoothY * 0.16;

    const cy = Math.cos(rotY), sy = Math.sin(rotY);
    const cx = Math.cos(rotX), sx = Math.sin(rotX);

    const ry = new Float32Array([
      cy, 0, -sy, 0,
      0, 1, 0, 0,
      sy, 0, cy, 0,
      0, 0, 0, 1
    ]);

    const rx = new Float32Array([
      1, 0, 0, 0,
      0, cx, sx, 0,
      0, -sx, cx, 0,
      0, 0, 0, 1
    ]);

    const trans = new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      offsetX, offsetY, distZ, 1
    ]);

    return mulMat(proj, mulMat(trans, mulMat(rx, ry)));
  };

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  canvas.classList.add('ready');

  let lastNow = performance.now();

  const render = (now) => {
    requestAnimationFrame(render);
    if (!isVisible || document.hidden) {
      lastNow = now;
      return;
    }

    const dt = Math.min(0.05, (now - lastNow) / 1000);
    lastNow = now;
    const tSec = prefersReduced ? 0 : now * 0.001;

    smoothX += (mouseX - smoothX) * 0.05;
    smoothY += (mouseY - smoothY) * 0.05;

    const isLight = document.documentElement.getAttribute('data-theme') === 'light';

    // Прозрачный фон canvas (позволяет течь чистому чертёжному фону сайта)
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // Деликатное 3D-дыхание узлов
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      n.x = n.bx + Math.sin(tSec * 0.7 + n.phase) * 0.045;
      n.y = n.by + Math.cos(tSec * 0.6 + n.phase * 1.1) * 0.045;
      n.z = n.bz + Math.sin(tSec * 0.5 + n.phase * 0.8) * 0.045;
    }

    // Заполняем буфер 3D-связей
    for (let e = 0; e < edges.length; e++) {
      const a = nodes[edges[e].a];
      const b = nodes[edges[e].b];
      const o = e * 6;
      linePositions[o] = a.x;     linePositions[o + 1] = a.y; linePositions[o + 2] = a.z;
      linePositions[o + 3] = b.x; linePositions[o + 4] = b.y; linePositions[o + 5] = b.z;
      lineAlphas[e * 2] = 0.85;
      lineAlphas[e * 2 + 1] = 0.85;
    }

    // Заполняем буфер узлов + бегущих световых импульсов
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      ptPositions[i * 3] = n.x;
      ptPositions[i * 3 + 1] = n.y;
      ptPositions[i * 3 + 2] = n.z;
      ptSizes[i] = 6.2;
      ptAlphas[i] = 0.75;
    }

    for (let s = 0; s < sparks.length; s++) {
      const sp = sparks[s];
      if (!prefersReduced) {
        sp.t += sp.speed * dt;
        if (sp.t >= 1) {
          sp.t -= 1;
          sp.edge = Math.floor(Math.random() * edges.length);
        }
      }
      const ed = edges[sp.edge];
      const a = nodes[ed.a];
      const b = nodes[ed.b];
      const u = sp.dir > 0 ? sp.t : 1 - sp.t;
      const idx = nodes.length + s;
      ptPositions[idx * 3] = a.x + (b.x - a.x) * u;
      ptPositions[idx * 3 + 1] = a.y + (b.y - a.y) * u;
      ptPositions[idx * 3 + 2] = a.z + (b.z - a.z) * u;
      ptSizes[idx] = 15.5;
      ptAlphas[idx] = Math.sin(sp.t * Math.PI);
    }

    const mvp = buildMVP(tSec);

    // 1. Рисуем 3D-линии матрицы
    gl.useProgram(progLine);
    gl.uniformMatrix4fv(gl.getUniformLocation(progLine, 'u_mvp'), false, mvp);
    if (isLight) {
      gl.uniform3f(gl.getUniformLocation(progLine, 'u_color'), 0.09, 0.45, 0.84);
      gl.uniform1f(gl.getUniformLocation(progLine, 'u_opacity'), 0.24);
    } else {
      gl.uniform3f(gl.getUniformLocation(progLine, 'u_color'), 0.32, 0.72, 1.0);
      gl.uniform1f(gl.getUniformLocation(progLine, 'u_opacity'), 0.28);
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, linePosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, linePositions, gl.DYNAMIC_DRAW);
    const lPosLoc = gl.getAttribLocation(progLine, 'a_pos');
    gl.enableVertexAttribArray(lPosLoc);
    gl.vertexAttribPointer(lPosLoc, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, lineAlphaBuf);
    gl.bufferData(gl.ARRAY_BUFFER, lineAlphas, gl.STATIC_DRAW);
    const lAlphaLoc = gl.getAttribLocation(progLine, 'a_alpha');
    gl.enableVertexAttribArray(lAlphaLoc);
    gl.vertexAttribPointer(lAlphaLoc, 1, gl.FLOAT, false, 0, 0);

    gl.drawArrays(gl.LINES, 0, edges.length * 2);

    // 2. Рисуем 3D-узлы и световые импульсы энергии
    gl.useProgram(progPoint);
    gl.uniformMatrix4fv(gl.getUniformLocation(progPoint, 'u_mvp'), false, mvp);
    gl.uniform1f(gl.getUniformLocation(progPoint, 'u_dpr'), dpr);

    gl.bindBuffer(gl.ARRAY_BUFFER, ptPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, ptPositions, gl.DYNAMIC_DRAW);
    const pPosLoc = gl.getAttribLocation(progPoint, 'a_pos');
    gl.enableVertexAttribArray(pPosLoc);
    gl.vertexAttribPointer(pPosLoc, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, ptSizeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, ptSizes, gl.DYNAMIC_DRAW);
    const pSizeLoc = gl.getAttribLocation(progPoint, 'a_size');
    gl.enableVertexAttribArray(pSizeLoc);
    gl.vertexAttribPointer(pSizeLoc, 1, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, ptAlphaBuf);
    gl.bufferData(gl.ARRAY_BUFFER, ptAlphas, gl.DYNAMIC_DRAW);
    const pAlphaLoc = gl.getAttribLocation(progPoint, 'a_alpha');
    gl.enableVertexAttribArray(pAlphaLoc);
    gl.vertexAttribPointer(pAlphaLoc, 1, gl.FLOAT, false, 0, 0);

    // Базовые узлы
    if (isLight) {
      gl.uniform3f(gl.getUniformLocation(progPoint, 'u_color'), 0.08, 0.44, 0.84);
      gl.uniform1f(gl.getUniformLocation(progPoint, 'u_opacity'), 0.48);
    } else {
      gl.uniform3f(gl.getUniformLocation(progPoint, 'u_color'), 0.36, 0.76, 1.0);
      gl.uniform1f(gl.getUniformLocation(progPoint, 'u_opacity'), 0.62);
    }
    gl.drawArrays(gl.POINTS, 0, nodes.length);

    // Бегущие световые импульсы (чуть ярче и голубее)
    if (isLight) {
      gl.uniform3f(gl.getUniformLocation(progPoint, 'u_color'), 0.06, 0.56, 0.96);
      gl.uniform1f(gl.getUniformLocation(progPoint, 'u_opacity'), 0.85);
    } else {
      gl.uniform3f(gl.getUniformLocation(progPoint, 'u_color'), 0.48, 0.88, 1.0);
      gl.uniform1f(gl.getUniformLocation(progPoint, 'u_opacity'), 0.95);
    }
    gl.drawArrays(gl.POINTS, nodes.length, sparks.length);
  };

  requestAnimationFrame(render);
})();
