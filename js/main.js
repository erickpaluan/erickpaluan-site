(() => {
  const root = document.documentElement;
  const button = document.querySelector('.theme-toggle');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // o tema salvo já foi aplicado por head.js, antes de a página aparecer

  // botão de tema no topo (só ícone) e dentro do hambúrguer (com o nome do tema para onde vai)
  const labels = document.querySelectorAll('[data-theme-label]');
  const syncLabels = () => {
    const dark = root.dataset.theme === 'dark';
    labels.forEach((label) => { label.textContent = dark ? 'Claro' : 'Escuro'; });
    if (button) button.setAttribute('aria-label', dark ? 'Ativar tema claro' : 'Ativar tema escuro');
  };
  syncLabels();
  let turns = 0;
  document.querySelectorAll('.theme-toggle, .menu-theme').forEach((control) => {
    control.addEventListener('click', () => {
      const next = root.dataset.theme === 'dark' ? 'light' : 'dark'; // o site abre sempre no claro
      if (!reduceMotion) {
        turns += 1;
        document.querySelectorAll('.theme-toggle svg, .menu-theme svg').forEach((icon) => { icon.style.transform = `rotate(${turns * 180}deg)`; });
      }
      const apply = () => {
        root.dataset.theme = next;
        try { localStorage.setItem('theme', next); } catch (e) { /* ignora */ }
        syncLabels();
      };
      // troca de tema num esmaecer só (uma "foto" da tela), em vez de animar a cor de cada elemento
      // a classe vt-tema separa esse esmaecer da troca de página (que sobe e desce o conteúdo)
      if (!reduceMotion && document.startViewTransition) {
        root.classList.add('vt-tema');
        document.startViewTransition(apply).finished.finally(() => root.classList.remove('vt-tema'));
      } else apply();
    });
  });

  document.querySelectorAll('[data-year]').forEach((element) => {
    element.textContent = String(new Date().getFullYear());
  });
})();

// Filtro Tudo / Notas / Textos na lista do blog (sem JS, a lista continua completa)
(() => {
  const bar = document.querySelector('.tag-filter');
  if (!bar) return;
  bar.hidden = false;
  const items = document.querySelectorAll('.post-item');
  bar.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-filter]');
    if (!btn) return;
    const kind = btn.dataset.filter;
    bar.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    items.forEach((item) => {
      const hide = !!kind && item.dataset.tipo !== kind;
      const wasHidden = item.hidden;
      item.hidden = hide;
      if (wasHidden && !hide) { // reaparece com um leve fade
        item.classList.remove('reveal');
        void item.offsetWidth;
        item.classList.add('reveal');
      }
    });
    // meses que ficaram sem nenhum post visível somem junto
    document.querySelectorAll('.month-group').forEach((group) => {
      group.hidden = !group.querySelector('.post-item:not([hidden])');
    });
  });
})();

// Barra fina de progresso de leitura nos artigos
(() => {
  const article = document.querySelector('.article');
  if (!article) return;
  const bar = document.createElement('div');
  bar.className = 'read-progress';
  bar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(bar);
  let queued = false;
  const update = () => {
    queued = false;
    const rect = article.getBoundingClientRect();
    const total = rect.height - innerHeight;
    const progress = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 0;
    bar.style.transform = `scaleX(${progress})`;
  };
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(update); } }, { passive: true });
  addEventListener('resize', update);
  update();
})();

// Abrindo o site direto do arquivo (file://), onde "/trabalhos" não existe: converte os links para arquivos reais.
// Na internet (e no "npm run dev") isto não faz nada.
(() => {
  if (location.protocol !== 'file:') return;
  const script = document.querySelector('script[src$="js/main.js"]');
  if (!script) return;
  const root = new URL('../', script.src).href;
  document.querySelectorAll('a[href^="/"]').forEach((a) => {
    const [path, hash] = a.getAttribute('href').split('#');
    let file = path === '/' ? 'index.html' : path.slice(1);
    if (file === 'blog') file = 'blog/index.html';
    else if (!/\.[a-z0-9]+$/i.test(file)) file += '.html';
    a.href = root + file + (hash ? `#${hash}` : '');
  });
})();

// Página 404: mostra o endereço procurado, sugere a página mais parecida e faz do "0" um atalho para o tema
(() => {
  const notFound = document.querySelector('.not-found');
  if (!notFound) return;

  const zero = notFound.querySelector('.nf-code svg');
  if (zero) zero.addEventListener('click', () => document.querySelector('.theme-toggle')?.click());

  const slot = notFound.querySelector('.nf-path');
  if (slot && location.pathname.length > 1) {
    slot.querySelector('code').textContent = location.pathname;
    slot.hidden = false;
  }

  const suggest = notFound.querySelector('.nf-suggest');
  const dataEl = document.getElementById('known-pages');
  if (!suggest || !dataEl) return;
  let known = [];
  try { known = JSON.parse(dataEl.textContent); } catch (e) { return; }

  const distance = (a, b) => { // distância de Levenshtein (quantas letras trocar para igualar)
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = row[0];
      row[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const tmp = row[j];
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = tmp;
      }
    }
    return row[b.length];
  };
  const segments = location.pathname.toLowerCase().replace(/\.html$/, '').split('/').filter(Boolean);
  const typed = segments[segments.length - 1] || '';
  let target = null;
  if (typed.length >= 3) {
    let best = null;
    for (const page of known) {
      for (const word of page.words) {
        const score = distance(typed, word) / Math.max(typed.length, word.length);
        if (!best || score < best.score) best = { page, score };
      }
    }
    if (best && best.score <= 0.4) target = best.page;
  }
  // endereço dentro de uma seção (/blog/qualquer-coisa): leva para a lista da seção
  if (!target && segments.length > 1) target = known.find((page) => page.path === `/${segments[0]}`) || null;
  if (target) {
    const link = suggest.querySelector('a');
    link.href = target.path;
    link.textContent = target.label;
    suggest.hidden = false;
  }
})();

// Botão "voltar ao topo": aparece depois de rolar uma tela
(() => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'to-top';
  button.setAttribute('aria-label', 'Voltar ao topo');
  button.title = 'Voltar ao topo';
  button.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
  document.body.appendChild(button);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  button.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    const skip = document.querySelector('.brand');
    if (skip) skip.focus({ preventScroll: true });
  });
  let queued = false;
  const update = () => { queued = false; button.classList.toggle('is-visible', scrollY > innerHeight * 0.8); };
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(update); } }, { passive: true });
  update();
})();

// Atalhos para o painel (/admin), sem link visível no site:
// - computador: código Konami (↑ ↑ ↓ ↓ ← → ← → B A) ou botão direito no nome
// - celular: tocar e segurar o nome
(() => {
  const ADMIN = '/admin';
  const brand = document.querySelector('.brand');

  const konami = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
  let step = 0;
  addEventListener('keydown', (event) => {
    if (event.target.closest && event.target.closest('input, textarea, select, [contenteditable]')) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    step = key === konami[step] ? step + 1 : (key === konami[0] ? 1 : 0);
    if (step === konami.length) { step = 0; location.href = ADMIN; }
  });

  if (!brand) return;
  let menu = null;
  const close = () => {
    if (!menu) return;
    menu.remove(); menu = null;
    removeEventListener('pointerdown', onOutside, true);
    removeEventListener('keydown', onKey);
    removeEventListener('scroll', close);
  };
  const onOutside = (event) => { if (menu && !menu.contains(event.target)) close(); };
  const onKey = (event) => { if (event.key === 'Escape') { close(); brand.focus(); } };
  const open = (focusFirst = false) => {
    close();
    menu = document.createElement('div');
    menu.className = 'brand-menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = `<a role="menuitem" href="${ADMIN}">Abrir o painel</a>`;
    document.body.appendChild(menu);
    const rect = brand.getBoundingClientRect();
    menu.style.left = `${Math.round(rect.left + scrollX)}px`;
    menu.style.top = `${Math.round(rect.bottom + scrollY + 8)}px`;
    if (focusFirst) menu.querySelector('a').focus({ preventScroll: true }); // só pelo teclado: no toque e no mouse não aparece o anel de foco
    addEventListener('pointerdown', onOutside, true);
    addEventListener('keydown', onKey);
    addEventListener('scroll', close, { passive: true });
  };

  // botão direito (e o toque longo no Android, que também dispara contextmenu)
  brand.addEventListener('contextmenu', (event) => { event.preventDefault(); open(event.clientX === 0 && event.clientY === 0); });

  // toque longo (iPhone não dispara contextmenu): abre o menu e cancela a navegação do toque
  let timer = null;
  let opened = false;
  let start = null;
  brand.addEventListener('touchstart', (event) => {
    opened = false;
    start = event.touches[0];
    timer = setTimeout(() => { opened = true; open(); if (navigator.vibrate) navigator.vibrate(10); }, 500);
  }, { passive: true });
  const cancel = () => clearTimeout(timer);
  brand.addEventListener('touchmove', (event) => {
    const t = event.touches[0];
    if (start && Math.hypot(t.clientX - start.clientX, t.clientY - start.clientY) > 10) cancel();
  }, { passive: true });
  brand.addEventListener('touchend', (event) => { cancel(); if (opened) event.preventDefault(); });
  brand.addEventListener('touchcancel', cancel);
  brand.addEventListener('click', (event) => { if (opened) { event.preventDefault(); opened = false; } });
})();

// Segredinho: "Designer" fica invisível. Com o mouse parado em cima do nome, ele aparece e vai trocando
// (Dev, Analista, Gamer); ao sair, some de novo. Leitor de tela usa o aria-label do link e não percebe a troca.
(() => {
  const role = document.querySelector('.brand-role');
  if (!role || !matchMedia('(hover: hover)').matches) return;
  const brand = role.closest('.brand');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const original = role.textContent;
  const words = [original, 'Dev', 'Analista', 'Gamer'];
  const REST = 450; // quanto tempo o mouse precisa ficar parado
  let i = 0;
  let restTimer = null;
  let cycle = null;
  const show = (text) => {
    role.classList.remove('role-swap');
    void role.offsetWidth;
    role.textContent = text;
    role.classList.add('role-swap');
  };
  const reveal = () => {
    brand.classList.add('is-revealed');
    if (reduceMotion) return;
    clearInterval(cycle);
    cycle = setInterval(() => { i = (i + 1) % words.length; show(words[i]); }, 900);
  };
  const waitForRest = () => {
    if (brand.classList.contains('is-revealed')) return;
    clearTimeout(restTimer);
    restTimer = setTimeout(reveal, REST);
  };
  brand.addEventListener('mouseenter', waitForRest);
  brand.addEventListener('mousemove', waitForRest);
  brand.addEventListener('mouseleave', () => {
    clearTimeout(restTimer);
    clearInterval(cycle);
    brand.classList.remove('is-revealed');
    i = 0;
    setTimeout(() => { if (!brand.classList.contains('is-revealed')) { role.classList.remove('role-swap'); role.textContent = original; } }, 300);
  });
})();

// Cabeçalho fixo: linha fina embaixo só depois que a página rola
(() => {
  const header = document.querySelector('.site-header');
  if (!header) return;
  const update = () => header.classList.toggle('is-stuck', scrollY > 4);
  update();
  addEventListener('scroll', update, { passive: true });
})();

// Menu hambúrguer: aparece quando o menu não cabe ao lado do nome (em vez de descer para baixo dele).
// Fecha com Esc, ao tocar num link ou fora do menu, e quando volta a caber
(() => {
  const header = document.querySelector('.site-header');
  const button = header && header.querySelector('.menu-toggle');
  const nav = header && header.querySelector('.nav');
  const name = header && header.querySelector('.brand-name');
  const toggle = header && header.querySelector('.theme-toggle');
  if (!button || !nav || !name) return;
  const links = [...nav.querySelectorAll('a')];
  const NAV_GAP = 32;
  const COL_GAP = 20;
  let navWidth = 0;
  // largura do texto do nome (o elemento em si pode esticar até a coluna inteira)
  const textWidth = (el) => { const range = document.createRange(); range.selectNodeContents(el); return Math.ceil(range.getBoundingClientRect().width); };
  // largura dos itens do menu no tamanho normal (medida antes de o menu virar lista grande)
  // sem animação enquanto mede e arruma o cabeçalho (senão o menu "abre e fecha" sozinho ao carregar)
  const quiet = () => {
    header.classList.add('is-instant');
    requestAnimationFrame(() => requestAnimationFrame(() => header.classList.remove('is-instant')));
  };
  const measure = () => {
    quiet();
    const wasCompact = header.classList.contains('is-compact');
    header.classList.remove('is-compact');
    navWidth = links.reduce((sum, link) => sum + link.scrollWidth, 0) + NAV_GAP * (links.length - 1);
    header.classList.toggle('is-compact', wasCompact);
  };
  let openedAt = 0;
  const setOpen = (open) => {
    if (open) openedAt = scrollY;
    header.classList.toggle('is-open', open);
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
  };
  const fit = () => {
    const style = getComputedStyle(header);
    const room = header.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const needed = textWidth(name) + COL_GAP + navWidth + COL_GAP + (toggle ? toggle.offsetWidth : 0);
    const compact = needed + 8 > room; // folga de 8 px: o nome nunca encosta no menu nem quebra
    if (compact === header.classList.contains('is-compact')) return;
    quiet();
    if (!compact) setOpen(false);
    header.classList.toggle('is-compact', compact);
  };
  quiet();
  header.classList.add('has-menu');
  measure();
  fit();
  if (document.fonts) document.fonts.ready.then(() => { measure(); fit(); });
  new ResizeObserver(fit).observe(header);
  button.addEventListener('click', () => setOpen(button.getAttribute('aria-expanded') !== 'true'));
  const closeNow = () => { quiet(); setOpen(false); };
  // ao tocar num item, o menu se recolhe (como no iOS) junto com a saída da página (ver "Troca de página")
  nav.addEventListener('click', (event) => {
    if (!event.target.closest('a')) return;
    if (event.defaultPrevented && header.classList.contains('is-open')) setOpen(false);
    else closeNow();
  });
  addEventListener('pageswap', closeNow); // antes de o navegador tirar a "foto" da página que sai
  addEventListener('pageshow', (event) => { if (event.persisted) closeNow(); }); // voltar pelo histórico
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && header.classList.contains('is-open')) { setOpen(false); button.focus(); }
  });
  document.addEventListener('click', (event) => { if (!header.contains(event.target)) setOpen(false); });
  // rolar a página fecha o menu (com uma folga para não fechar com um toque que mexe a tela)
  addEventListener('scroll', () => {
    if (header.classList.contains('is-open') && Math.abs(scrollY - openedAt) > 12) setOpen(false);
  }, { passive: true });
})();

// Troca de página: o conteúdo sobe um pouco e some, e a próxima página entra com uma subida curta.
// Feita no próprio site (classe is-leaving + CSS), para funcionar igual em qualquer navegador.
(() => {
  const root = document.documentElement;
  const PAGE_MS = 140; // mesmo tempo do menu fechando (--page-dur no CSS)
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // captura: roda antes do menu, que então só fecha (com animação) em vez de fechar na hora
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (link.target || link.hasAttribute('download')) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || url.pathname.startsWith('/admin')) return;
    if (url.pathname === location.pathname && url.search === location.search) return; // âncora na mesma página
    if (/\.(pdf|xml|png|jpe?g|webp|svg|zip)$/i.test(url.pathname)) return;
    event.preventDefault();
    root.classList.add('is-leaving');
    setTimeout(() => { location.href = url.href; }, PAGE_MS);
  }, true);
  // voltar pelo histórico mostra a página guardada: ela não pode ficar sumida
  addEventListener('pageshow', (event) => { if (event.persisted) root.classList.remove('is-leaving'); });
})();
