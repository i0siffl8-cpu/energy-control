// Интерактивный компактный мини-щит 380V Energy Control (стиль Schneider, без бренда)
// Ввод 3 фаз L1/L2/L3 (3P автомат) + шины PE/N + 6 отходящих автоматов с живыми линиями тока.

document.addEventListener('DOMContentLoaded', () => {
  const wrap = document.getElementById('ecPanelWrap');
  const panel = document.getElementById('ecPanel');
  const masterBtn = document.getElementById('ecMasterBtn');
  const masterState = document.getElementById('ecMasterState');
  const totalKwEl = document.getElementById('ecTotalKw');
  const statusEl = document.getElementById('ecPanelStatus');
  const resetBtn = document.getElementById('ecResetBtn');

  if (!panel || !masterBtn) return;

  const breakers = Array.from(panel.querySelectorAll('.ec-mcb'));
  const labels = Array.from(panel.querySelectorAll('.ec-label-item'));
  const tracks = Array.from(panel.querySelectorAll('.ec-track'));
  const masterVisi = Array.from(masterBtn.querySelectorAll('.ec-visi'));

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
      osc.frequency.setValueAtTime(turningOn ? 340 : 210, now);
      osc.frequency.exponentialRampToValueAtTime(turningOn ? 115 : 70, now + 0.032);

      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.036);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.04);
    } catch (e) {}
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
      const visi = b.querySelector('.ec-visi');
      const label = labels.find((l) => l.dataset.for === id);
      const labelKw = label ? label.querySelector('small') : null;
      const track = tracks.find((t) => t.dataset.track === id);

      b.classList.toggle('is-on', isOn);
      b.setAttribute('aria-pressed', String(isOn));
      if (visi) visi.textContent = isOn ? 'I' : 'O';

      if (track) track.classList.toggle('is-on', isOn);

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
    masterVisi.forEach((v) => { v.textContent = masterOn ? 'I' : 'O'; });
    if (masterState) masterState.textContent = masterOn ? 'L1·L2·L3' : 'ОТКЛ';

    panel.classList.toggle('is-off', !masterOn || activeCount === 0);

    const ledActive = masterOn && groupState.led;
    if (wrap) wrap.setAttribute('data-led', ledActive ? 'on' : 'off');

    if (totalKwEl) totalKwEl.textContent = `${totalKw.toFixed(1)} кВт`;

    if (statusEl) {
      const dot = '<span class="ec-status-dot"></span>';
      if (!masterOn) {
        statusEl.innerHTML = `${dot}Вводной 3P автомат отключён — линии обесточены`;
      } else if (activeCount === breakers.length) {
        statusEl.innerHTML = `${dot}3 фазы распределены равномерно · щёлкайте автоматы`;
      } else if (activeCount === 0) {
        statusEl.innerHTML = `${dot}Все отходящие группы отключены`;
      } else {
        statusEl.innerHTML = `${dot}Под нагрузкой ${activeCount} из ${breakers.length} линий${!ledActive ? ' · LED выключен' : ''}`;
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

  syncUI();
});
