// Интерактивность сайта Energy Control

document.addEventListener('DOMContentLoaded', () => {
  const header = document.getElementById('siteHeader');
  const scrollProgress = document.getElementById('scrollProgress');
  const burgerBtn = document.getElementById('burgerBtn');
  const mobileDrawer = document.getElementById('mobileDrawer');
  const scrollTopBtn = document.getElementById('scrollTopBtn');
  const requestForm = document.getElementById('requestForm');
  const toastEl = document.getElementById('copyToast');
  const themeToggle = document.getElementById('themeToggle');

  // 0. Переключатель светлой / тёмной темы с сохранением между страницами
  const applyTheme = (theme) => {
    if (theme === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    if (themeToggle) {
      const isLight = theme === 'light';
      themeToggle.setAttribute('aria-label', isLight ? 'Включить тёмную тему' : 'Включить светлую тему');
      themeToggle.setAttribute('title', isLight ? 'Тёмная тема' : 'Светлая тема');
    }
  };

  if (themeToggle) {
    applyTheme(localStorage.getItem('ec-theme') === 'light' ? 'light' : 'dark');
    themeToggle.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      localStorage.setItem('ec-theme', next);
      applyTheme(next);
    });
  }

  // 1. Фиксированная шапка, прогресс-бар и кнопка «Наверх»
  const onScroll = () => {
    const y = window.scrollY;
    if (header) header.classList.toggle('scrolled', y > 24);
    if (scrollTopBtn) scrollTopBtn.classList.toggle('visible', y > 540);
    if (scrollProgress) {
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      const pct = maxScroll > 0 ? Math.min(100, (y / maxScroll) * 100) : 0;
      scrollProgress.style.width = `${pct}%`;
    }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  if (scrollTopBtn) {
    scrollTopBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  // 2. Мобильное меню
  if (burgerBtn && mobileDrawer) {
    burgerBtn.addEventListener('click', () => {
      const isOpen = mobileDrawer.classList.toggle('open');
      burgerBtn.setAttribute('aria-expanded', String(isOpen));
    });
    mobileDrawer.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        mobileDrawer.classList.remove('open');
        burgerBtn.setAttribute('aria-expanded', 'false');
      });
    });
  }

  // 3. Автоматическая подсветка текущего из 7 направлений в липкой ленте (Systems Subnav)
  const subnavPills = Array.from(document.querySelectorAll('.systems-subnav .subnav-pill'));
  const subnavTrack = document.querySelector('.systems-subnav-track');
  const trackedSections = subnavPills
    .map((pill) => ({
      pill,
      el: document.querySelector(pill.getAttribute('href'))
    }))
    .filter((item) => item.el);

  let activeId = '';
  const updateSubnav = () => {
    if (!trackedSections.length) return;
    const triggerLine = window.scrollY + 180;
    let current = trackedSections[0];
    for (const item of trackedSections) {
      const top = item.el.getBoundingClientRect().top + window.scrollY;
      if (top <= triggerLine) {
        current = item;
      }
    }
    const nextId = current.el.id;
    if (nextId !== activeId) {
      activeId = nextId;
      subnavPills.forEach((p) => p.classList.remove('active'));
      current.pill.classList.add('active');
      if (subnavTrack && subnavTrack.scrollWidth > subnavTrack.clientWidth) {
        const pillLeft = current.pill.offsetLeft - 24;
        subnavTrack.scrollTo({ left: Math.max(0, pillLeft), behavior: 'smooth' });
      }
    }
  };

  window.addEventListener('scroll', updateSubnav, { passive: true });
  updateSubnav();

  // 4. Копирование телефона и почты в 1 клик (шапка + блок контактов)
  let toastTimer = null;
  const showToast = (text) => {
    if (!toastEl) return;
    toastEl.textContent = text;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
  };

  document.querySelectorAll('.copy-trigger').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const val = btn.dataset.copy;
      if (!val) return;
      try {
        await navigator.clipboard.writeText(val);
        showToast(`Скопировано: ${val}`);
      } catch {
        showToast(val);
      }
    });
  });

  // 5. Форма быстрой заявки -> переход в WhatsApp с предзаполненным сообщением
  if (requestForm) {
    requestForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('clientName')?.value.trim() || '';
      const service = document.getElementById('clientService')?.value || 'Консультация';
      const comment = document.getElementById('clientComment')?.value.trim() || '';

      const message = [
        'Здравствуйте! Обращение с сайта Energy Control:',
        name ? `Имя / Компания: ${name}` : '',
        `Направление: ${service}`,
        comment ? `Задача: ${comment}` : ''
      ]
        .filter(Boolean)
        .join('\n');

      window.open(`https://wa.me/77473027242?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
    });
  }
});
