// WebGL оптическое освещение и мягкий параллакс для тематического фотофона Hero Energy Control
// Создаёт деликатный живой свет, бегущие инженерные линии сетки и плавный отклик фото на курсор.

(() => {
  const canvas = document.getElementById('heroWebgl');
  const mediaBg = document.getElementById('heroMediaBg');
  const mediaImg = mediaBg ? mediaBg.querySelector('img') : null;
  if (!canvas) return;

  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const heroSection = canvas.closest('.hero') || canvas.parentElement;

  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, powerPreference: 'low-power' })
    || canvas.getContext('experimental-webgl', { alpha: true, antialias: true });
  if (!gl) return;

  const vsSrc = `
    attribute vec2 a_pos;
    varying vec2 v_uv;
    void main() {
      v_uv = a_pos * 0.5 + 0.5;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  const fsSrc = `
    precision mediump float;
    varying vec2 v_uv;
    uniform vec2 u_res;
    uniform float u_time;
    uniform vec2 u_mouse;
    uniform float u_light;

    void main() {
      vec2 uv = gl_FragCoord.xy / u_res.xy;
      float aspect = u_res.x / max(u_res.y, 1.0);
      vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);
      vec2 m = vec2((u_mouse.x - 0.5) * aspect, (1.0 - u_mouse.y) - 0.5);

      // Мягкий оптический луч, плавно скользящий за курсором
      float dMouse = length(p - m);
      float spot = exp(-dMouse * 2.2);

      // Диагональный световой блик (как отражение света на полированном щитке/автоматах)
      float sweepPos = fract(u_time * 0.065) * 2.6 - 0.8;
      float diag = uv.x * 0.78 + uv.y * 0.22;
      float sweep = exp(-pow((diag - sweepPos) * 5.2, 2.0)) * smoothstep(0.28, 0.85, uv.x);

      // Тонкая инженерная чертёжная сетка с мягкими импульсами по горизонтальным/вертикальным линиям
      vec2 gCoord = gl_FragCoord.xy / 64.0;
      vec2 gDist = abs(fract(gCoord - 0.5) - 0.5);
      float lineX = smoothstep(0.022, 0.0, gDist.x);
      float lineY = smoothstep(0.022, 0.0, gDist.y);

      float pulseX = smoothstep(0.88, 1.0, sin(uv.y * 5.0 - u_time * 1.4 + floor(gCoord.x) * 1.7));
      float pulseY = smoothstep(0.88, 1.0, sin(uv.x * 5.0 - u_time * 1.2 + floor(gCoord.y) * 2.1));
      float gridPulse = (lineX * pulseX + lineY * pulseY) * smoothstep(0.25, 0.82, uv.x);

      vec3 colLight = vec3(0.10, 0.52, 0.94);
      vec3 colDark  = vec3(0.32, 0.76, 1.00);
      vec3 col = mix(colDark, colLight, u_light);

      float alpha =
        spot * mix(0.20, 0.13, u_light) +
        sweep * mix(0.16, 0.18, u_light) +
        gridPulse * mix(0.32, 0.24, u_light);

      // Плавное затухание у нижней границы Hero
      alpha *= smoothstep(0.0, 0.14, uv.y);

      gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.45));
    }
  `;

  const compile = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
  };

  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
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

  let mx = 0.72, my = 0.45;
  let tx = 0.72, ty = 0.45;
  let lightMix = document.documentElement.getAttribute('data-theme') === 'light' ? 1.0 : 0.0;
  let isVisible = true;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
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

  if (heroSection) {
    heroSection.addEventListener('mousemove', (e) => {
      const rect = heroSection.getBoundingClientRect();
      tx = (e.clientX - rect.left) / Math.max(rect.width, 1);
      ty = (e.clientY - rect.top) / Math.max(rect.height, 1);
    }, { passive: true });

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      }, { threshold: 0.02 });
      io.observe(heroSection);
    }
  }

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  canvas.classList.add('ready');

  const start = performance.now();
  const render = (now) => {
    requestAnimationFrame(render);
    if (!isVisible || document.hidden) return;

    const targetLight = document.documentElement.getAttribute('data-theme') === 'light' ? 1.0 : 0.0;
    lightMix += (targetLight - lightMix) * 0.08;
    mx += (tx - mx) * 0.05;
    my += (ty - my) * 0.05;

    // Деликатный параллакс самого фотофона за курсором
    if (mediaImg && !prefersReduced) {
      const px = (mx - 0.5) * -14;
      const py = (my - 0.5) * -10;
      mediaImg.style.transform = `translate3d(${px.toFixed(2)}px, ${py.toFixed(2)}px, 0) scale(1.04)`;
    }

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uTime, prefersReduced ? 0 : (now - start) * 0.001);
    gl.uniform2f(uMouse, mx, my);
    gl.uniform1f(uLight, lightMix);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  requestAnimationFrame(render);
})();
