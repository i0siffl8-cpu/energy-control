// Интерактивный фронтальный электрощит Energy Control (6 групп + вводной рубильник QF0)
// Поддержка клика по любому автомату или его подписи, живой расчёт нагрузки (кВт),
// управление LED-подсветкой щита от QF1 и мягкий механический щелчок.

document.addEventListener('DOMContentLoaded', () => {
  const wrap = document.getElementById('ecPanelWrap');
  const panel = document.getElementById('ecPanel');
  const masterBtn = document.getElementById('ecMasterBtn');
  const masterState = document.getElementById('ecMasterState');
  const totalKwEl = document.getElementById('ecTotalKw');
  const v1El = document.getElementById('ecVolt1');
  const v2El = document.getElementById('ecVolt2');
  const v3El = document.getElementById('ecVolt3');
  const statusEl = document.getElementById('ecPanelStatus');
  const resetBtn = document.getElementById('ecResetBtn');

  if (!panel || !masterBtn) return;

  const breakers = Array.from(panel.querySelectorAll('.ec-breaker'));
  const labels = Array.from(panel.querySelectorAll('.ec-label-item'));

  // Небольшой синтезированный механический щелчок автомата (без аудиофайлов)
  let audioCtx = null;
  const playClickSound = (turningOn) => {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();

      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(turningOn ? 340 : 220, now);
      osc.frequency.exponentialRampToValueAtTime(turningOn ? 110 : 75, now + 0.032);

      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.036);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.04);
    } catch (e) {
      // Игнорируем, если звук заблокирован браузером
    }
  };

  let masterOn = true;
  const groupState = {};
  breakers.forEach((b) => {
    groupState[b.dataset.id] = true;
  });

  const syncUI = () => {
    let totalKw = 0;
    let activeCount = 0;

    breakers.forEach((b) => {
      const id = b.dataset.id;
      const isOn = masterOn && groupState[id];
      const kw = parseFloat(b.dataset.kw || '0');
      const flag = b.querySelector('.ec-b-flag');
      const label = labels.find((l) => l.dataset.for === id);
      const labelKw = label ? label.querySelector('small') : null;

      b.classList.toggle('is-on', isOn);
      b.setAttribute('aria-pressed', String(isOn));
      if (flag) flag.textContent = isOn ? 'I' : 'O';

      if (label) {
        label.classList.toggle('is-on', isOn);
        if (labelKw) labelKw.textContent = isOn ? `${kw.toFixed(1)} кВт` : 'OFF';
      }

      if (isOn) {
        totalKw += kw;
        activeCount += 1;
      }
    });

    masterBtn.classList.toggle('is-on', masterOn);
    masterBtn.setAttribute('aria-pressed', String(masterOn));
    if (masterState) masterState.textContent = masterOn ? 'ВВОД ВКЛ' : 'ВВОД ВЫКЛ';

    panel.classList.toggle('is-off', !masterOn || activeCount === 0);

    // LED-подсветка щита управляется 1-м автоматом (QF1 · Свет / LED)
    const ledActive = masterOn && groupState.led;
    if (wrap) wrap.setAttribute('data-led', ledActive ? 'on' : 'off');

    if (totalKwEl) totalKwEl.textContent = `${totalKw.toFixed(1)} кВт`;
    if (v1El && v2El && v3El) {
      if (masterOn) {
        v1El.textContent = '229V';
        v2El.textContent = '231V';
        v3El.textContent = '228V';
      } else {
        v1El.textContent = '0V';
        v2El.textContent = '0V';
        v3El.textContent = '0V';
      }
    }

    if (statusEl) {
      const dot = '<span class="ec-status-dot"></span>';
      if (!masterOn) {
        statusEl.innerHTML = `${dot}Вводной автомат QF0 отключён — щит обесточен`;
      } else if (activeCount === breakers.length) {
        statusEl.innerHTML = `${dot}Все 6 групп под нагрузкой · нажмите на любой автомат`;
      } else if (activeCount === 0) {
        statusEl.innerHTML = `${dot}Все отходящие группы отключены`;
      } else {
        statusEl.innerHTML = `${dot}Активно групп: ${activeCount} из ${breakers.length}${!ledActive ? ' · LED-подсветка выключена' : ''}`;
      }
    }

    if (resetBtn) {
      resetBtn.hidden = masterOn && activeCount === breakers.length;
    }
  };

  const toggleGroup = (id) => {
    if (!masterOn) {
      masterOn = true;
      groupState[id] = true;
      playClickSound(true);
    } else {
      groupState[id] = !groupState[id];
      playClickSound(groupState[id]);
    }
    syncUI();
  };

  // Клики и синхронный ховер между автоматами и их подписями
  breakers.forEach((b) => {
    const id = b.dataset.id;
    const label = labels.find((l) => l.dataset.for === id);
    b.addEventListener('click', () => toggleGroup(id));
    b.addEventListener('mouseenter', () => label && label.classList.add('is-hovered'));
    b.addEventListener('mouseleave', () => label && label.classList.remove('is-hovered'));
  });

  labels.forEach((l) => {
    const id = l.dataset.for;
    const breaker = breakers.find((b) => b.dataset.id === id);
    l.addEventListener('click', () => toggleGroup(id));
    l.addEventListener('mouseenter', () => breaker && breaker.classList.add('is-hovered'));
    l.addEventListener('mouseleave', () => breaker && breaker.classList.remove('is-hovered'));
  });

  masterBtn.addEventListener('click', () => {
    masterOn = !masterOn;
    playClickSound(masterOn);
    syncUI();
  });

  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      masterOn = true;
      breakers.forEach((b) => { groupState[b.dataset.id] = true; });
      playClickSound(true);
      syncUI();
    });
  }

  // Лёгкое «дыхание» напряжения фаз на 1 В раз в пару секунд (как на реальном вольтметре)
  setInterval(() => {
    if (!masterOn || document.hidden) return;
    const jitter = () => 228 + Math.floor(Math.random() * 4);
    if (v1El) v1El.textContent = `${jitter()}V`;
    if (v2El) v2El.textContent = `${jitter()}V`;
    if (v3El) v3El.textContent = `${jitter()}V`;
  }, 2400);

  syncUI();
});
