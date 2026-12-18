// Тематический инженерный WebGL-фон для Hero Energy Control
// Чистый WebGL (без внешних библиотек): плавные потоки энергии и инженерная сетка,
// адаптируется под светлую и тёмную тему в реальном времени.

(() => {
  const canvas = document.getElementById('heroWebgl');
  if (!canvas) return;

  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReduced) return;

  const gl = canvas.getContext('webgl', { alpha: false, antialias: true, powerPreference: 'low-power' })
    || canvas.getContext('experimental-webgl', { alpha: false, antialias: true });
  if (!gl) return;

  const vertSrc = `
    attribute vec2 a_pos;
    varying vec2 v_uv;
    void main() {
      v_uv = a_pos * 0.5 + 0.5;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  const fragSrc = `
    precision mediump float;
    varying vec2 v_uv;
    uniform vec2 u_res;
    uniform float u_time;
    uniform vec2 u_mouse;
    uniform float u_light;

    // Плавный 2D шум для инженерных силовых потоков
    vec2 hash(vec2 p) {
      p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
      return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(dot(hash(i + vec2(0.0, 0.0)), f - vec2(0.0, 0.0)),
            dot(hash(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0)), u.x),
        mix(dot(hash(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)),
            dot(hash(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.52;
      mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = rot * p * 1.95;
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec2 uv = gl_FragCoord.xy / u_res.xy;
      float aspect = u_res.x / max(u_res.y, 1.0);
      vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);

      // Деликатная реакция на курсор
      vec2 m = vec2((u_mouse.x - 0.5) * aspect, (1.0 - u_mouse.y) - 0.5);
      float mDist = length(p - m);
      float mouseGlow = exp(-mDist * 2.4);

      float t = u_time * 0.14;

      // Многослойное поле потоков (воздух + энергия + теплообмен)
      vec2 q = vec2(
        fbm(p * 1.6 + vec2(t * 0.6, -t * 0.25)),
        fbm(p * 1.6 + vec2(-t * 0.35, t * 0.5) + 4.2)
      );
      float field = fbm(p * 1.85 + q * 1.15 + vec2(t * 0.2, 0.0) - (p - m) * mouseGlow * 0.22);

      // Тонкие инженерные изогипсы (контурные линии поля)
      float contourRaw = abs(fract(field * 6.5 + 0.5) - 0.5);
      float contour = smoothstep(0.055, 0.0, contourRaw);

      // Мягкая чертёжная сетка на фоне
      vec2 gridCoord = gl_FragCoord.xy / 52.0;
      vec2 gridLine = abs(fract(gridCoord - 0.5) - 0.5) / 0.032;
      float grid = 1.0 - min(min(gridLine.x, gridLine.y), 1.0);

      // Узлы пересечений сетки с мягким импульсом
      vec2 cellId = floor(gridCoord + 0.5);
      float nodePulse = 0.5 + 0.5 * sin(u_time * 1.2 + dot(cellId, vec2(1.7, 2.3)));
      vec2 nodeDist = abs(fract(gridCoord + 0.5) - 0.5);
      float nodeDot = smoothstep(0.065, 0.0, length(nodeDist)) * nodePulse;

      // Смещение визуального акцента правее, чтобы слева текст читался максимально чисто
      float rightFocus = smoothstep(-0.35, 0.95, p.x);
      float waveGlow = smoothstep(-0.2, 0.65, field) * (0.45 + 0.55 * rightFocus);

      // --- СВЕТЛАЯ ТЕМА (чистый инженерный премиум) ---
      vec3 lightBg1 = vec3(0.961, 0.976, 0.992); // #f5f9fd
      vec3 lightBg2 = vec3(0.910, 0.949, 0.988); // #e8f2fc
      vec3 lightWave = vec3(0.765, 0.875, 0.985);
      vec3 lightLine = vec3(0.094, 0.490, 0.890); // #187de3
      vec3 lightCyan = vec3(0.160, 0.670, 0.860);

      vec3 colLight = mix(lightBg1, lightBg2, smoothstep(0.0, 1.0, uv.x * 0.7 + (1.0 - uv.y) * 0.3));
      colLight = mix(colLight, lightWave, waveGlow * 0.55);
      colLight = mix(colLight, lightLine, contour * (0.14 + 0.14 * rightFocus + 0.12 * mouseGlow));
      colLight = mix(colLight, lightLine, grid * 0.055);
      colLight = mix(colLight, lightCyan, nodeDot * (0.12 + 0.18 * rightFocus + 0.15 * mouseGlow));
      colLight += vec3(0.04, 0.12, 0.22) * mouseGlow * 0.10;

      // --- ТЁМНАЯ ТЕМА (глубокий тёмно-синий инжиниринг) ---
      vec3 darkBg1 = vec3(0.024, 0.055, 0.102);  // #060e1a
      vec3 darkBg2 = vec3(0.047, 0.114, 0.212);  // #0c1d36
      vec3 darkWave = vec3(0.075, 0.235, 0.440);
      vec3 darkLine = vec3(0.280, 0.690, 0.990);
      vec3 darkCyan = vec3(0.320, 0.850, 0.960);

      vec3 colDark = mix(darkBg1, darkBg2, smoothstep(0.0, 1.0, uv.x * 0.75 + (1.0 - uv.y) * 0.25));
      colDark = mix(colDark, darkWave, waveGlow * 0.62);
      colDark = mix(colDark, darkLine, contour * (0.22 + 0.22 * rightFocus + 0.16 * mouseGlow));
      colDark = mix(colDark, darkLine, grid * 0.065);
      colDark = mix(colDark, darkCyan, nodeDot * (0.18 + 0.25 * rightFocus + 0.22 * mouseGlow));
      colDark += vec3(0.08, 0.24, 0.44) * mouseGlow * 0.24;

      vec3 col = mix(colDark, colLight, u_light);

      // Мягкое затухание внизу, чтобы фон бесшовно переходил в следующую секцию
      float bottomFade = smoothstep(0.0, 0.18, uv.y);
      vec3 pageBg = mix(vec3(0.024, 0.055, 0.102), vec3(0.957, 0.969, 0.984), u_light);
      col = mix(pageBg, col, bottomFade);

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  const compile = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  };

  const vs = compile(gl.VERTEX_SHADER, vertSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fragSrc);
  if (!vs || !fs) return;

  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;

  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  const aPos = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const uRes = gl.getUniformLocation(prog, 'u_res');
  const uTime = gl.getUniformLocation(prog, 'u_time');
  const uMouse = gl.getUniformLocation(prog, 'u_mouse');
  const uLight = gl.getUniformLocation(prog, 'u_light');

  let mouseX = 0.72;
  let mouseY = 0.42;
  let targetX = 0.72;
  let targetY = 0.42;
  let lightMix = document.documentElement.getAttribute('data-theme') === 'light' ? 1.0 : 0.0;
  let isVisible = true;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width * dpr));
    const h = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
  };

  window.addEventListener('resize', resize, { passive: true });
  resize();

  const heroSection = canvas.closest('.hero') || canvas.parentElement;
  if (heroSection) {
    heroSection.addEventListener('mousemove', (e) => {
      const rect = heroSection.getBoundingClientRect();
      targetX = (e.clientX - rect.left) / Math.max(rect.width, 1);
      targetY = (e.clientY - rect.top) / Math.max(rect.height, 1);
    }, { passive: true });

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      }, { threshold: 0.02 });
      io.observe(heroSection);
    }
  }

  canvas.classList.add('ready');

  const start = performance.now();
  const render = (now) => {
    requestAnimationFrame(render);
    if (!isVisible || document.hidden) return;

    const targetLight = document.documentElement.getAttribute('data-theme') === 'light' ? 1.0 : 0.0;
    lightMix += (targetLight - lightMix) * 0.08;
    mouseX += (targetX - mouseX) * 0.045;
    mouseY += (targetY - mouseY) * 0.045;

    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uTime, (now - start) * 0.001);
    gl.uniform2f(uMouse, mouseX, mouseY);
    gl.uniform1f(uLight, lightMix);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  requestAnimationFrame(render);
})();
