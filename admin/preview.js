/* Prévia ao vivo do painel: monta a página do site (o mesmo HTML que o build.js gera)
   dentro de um iframe, usando o HTML e o CSS que estão no repositório. Atualiza a cada tecla. */
(() => {
  const PALUAN = 'https://www.frompaluan.com.br';
  const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const HOME_LIMIT = 4;
  const SHELLS = { home: 'index.html', sobre: 'sobre.html', trabalhos: 'trabalhos.html', blog: 'blog/index.html', post: 'blog/index.html' };
  const PATHS = { home: '/', sobre: '/sobre', trabalhos: '/trabalhos', blog: '/blog' };

  // ---------- datas e texto (iguais ao build.js) ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slugify = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const toDate = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? new Date(`${iso}T12:00:00Z`) : null);
  const fmtLong = (d) => (d ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' }).format(d) : '');
  const isoDay = (d) => (d ? d.toISOString().slice(0, 10) : '');
  const shortMonth = (d) => MONTHS[d.getUTCMonth()].slice(0, 3).toLowerCase();
  const monthYear = (d) => (d ? `${shortMonth(d)} ${d.getUTCFullYear()}` : '');
  const dayMonth = (d) => (d ? `${d.getUTCDate()} ${shortMonth(d)}` : '');
  const monthLabel = (d) => (d ? `${MONTHS[d.getUTCMonth()]} de ${d.getUTCFullYear()}` : 'Sem data');
  const md = (text) => (window.marked ? window.marked.parse(text || '') : `<p>${esc(text)}</p>`);
  const plain = (text) => md(text).replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
  const excerpt = (text, max = 220) => (text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text);

  // post do painel ({ slug, data, body }) no formato que os modelos usam
  function toPost({ slug, data = {}, body = '' }) {
    const date = toDate(data.date);
    const isNote = data.tipo === 'nota';
    return {
      slug, isNote, date, body,
      title: data.title || `Nota de ${fmtLong(date)}`,
      summary: data.description || excerpt(plain(body)) || 'Nota sem texto',
      tags: data.tags || [],
      draft: !!data.draft,
      minutes: Math.max(1, Math.round(body.split(/\s+/).filter(Boolean).length / 200)),
    };
  }

  // ---------- modelos (cópia dos trechos do build.js) ----------
  const block = (id, title, inner) => `<section class="block" aria-labelledby="${id}">
        <h2 class="block-title" id="${id}">${title}</h2>
        ${inner}
      </section>`;
  const seeAll = (total, href, label) => (total > HOME_LIMIT ? `<a class="more" href="${href}">${label}</a>` : '');
  const socialLinks = (site) => [
    ...(site.email ? [`<a href="mailto:${esc(site.email)}">E-mail</a>`] : []),
    ...(site.redes || []).filter((r) => r.nome && r.url).map((r) => `<a href="${esc(r.url)}">${esc(r.nome)}</a>`),
  ];
  const postItem = (p, short = false) => {
    const meta = short ? dayMonth(p.date) : monthYear(p.date);
    const draft = p.draft ? ' <em>(rascunho)</em>' : '';
    const title = p.isNote ? `<span class="badge">Nota</span> ${esc(p.summary)}${draft}` : `${esc(p.title)}${draft}`;
    return `<li class="row${p.isNote ? ' row--nota' : ''}"><a href="/blog/${esc(p.slug)}"><span class="row-title">${title}</span><time class="row-meta">${meta}</time></a></li>`;
  };

  const NOTE_ARROW = '<svg class="note-arrow" viewBox="0 0 40 22" aria-hidden="true" focusable="false"><path d="M38 6c-8-4-20-4-30 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M12 6.5 7.5 12.5l7 1.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const homeIntro = (site) => {
    const c = site.inicio || {};
    const text = [c.titulo, c.texto].filter(Boolean).map((t) => esc(t.trim())).join(' ');
    return `<section class="intro"><p>${text || 'Escreva a apresentação.'}</p>${c.assinatura ? `<p class="hand-sign${c.letra === 'lc' ? ' hand--lc' : ''}">${esc(c.assinatura)}</p>` : ''}<p class="intro-links"><a href="https://www.frompaluan.com.br" target="_blank" rel="noopener">${esc((site.paluan || {}).botao || 'Conhecer a Paluan')} ↗</a>${site.email ? `<span aria-hidden="true"> · </span><a href="mailto:${esc(site.email)}">Fale comigo</a>` : ''}${site.curriculo ? '<span aria-hidden="true"> · </span><a href="#">Currículo ↓</a>' : ''}</p></section>`;
  };
  const homeNow = (site) => {
    const a = site.agora || {};
    const items = (a.itens || []).filter((i) => i.rotulo || i.texto);
    if (!items.length) return '';
    const when = toDate(a.atualizado);
    return block('agora', 'Agora', `<ul class="rows rows--plain">
${items.map((i) => `<li class="row row--label"><span class="row-label">${esc(i.rotulo)}</span><span class="row-text">${esc(i.texto)}</span></li>`).join('\n')}
        </ul>${when ? `<p class="block-note">Atualizado em <time>${fmtLong(when)}</time>.</p>` : ''}`);
  };
  const homeWork = (work, site = {}) => {
    const hand = (site.inicio || {}).letra === 'lc' ? ' hand--lc' : '';
    const all = (work.projetos || []).filter((w) => w.titulo);
    if (!all.length) return '';
    return block('trabalhos-inicio', 'Trabalhos', `<ul class="rows">
${all.slice(0, HOME_LIMIT).map((w) => `<li class="row${w.nota ? ' has-note' : ''}"><a href="/trabalhos#${slugify(w.titulo)}"><span class="row-title">${esc(w.titulo)}</span><span class="row-meta">${esc(w.tipo)}</span></a>${w.nota ? `<span class="hand-note${hand}">${NOTE_ARROW}<span>${esc(w.nota)}</span></span>` : ''}</li>`).join('\n')}
        </ul>${seeAll(all.length, '/trabalhos', 'Ver todos os trabalhos')}`);
  };
  const homeLatest = (posts) => {
    const published = posts.filter((p) => !p.draft);
    if (!published.length) return '';
    return block('recentes', 'Blog', `<ul class="rows">${published.slice(0, HOME_LIMIT).map((p) => postItem(p)).join('')}</ul>${seeAll(published.length, '/blog', 'Ver todos os posts')}`);
  };
  const paluanBlock = (site) => {
    const c = site.paluan || {};
    return block('paluan', 'Paluan', `<p>${esc(c.texto)} <a href="${PALUAN}">${esc(c.botao || 'Conhecer a Paluan')} ↗</a></p>`);
  };
  const homeMore = (site) => {
    const links = socialLinks(site);
    return links.length ? block('mais', 'Mais', `<p class="links-line">${links.join('<span aria-hidden="true"> · </span>')}</p>`) : '';
  };
  const aboutBody = (about, work, site) => {
    const trail = (work.trilha || []).filter((t) => t.onde);
    const links = socialLinks(site);
    return `<div class="prose">${md(about)}</div>${trail.length ? block('trilha', 'Por onde passei', `<ul class="rows rows--plain">
${trail.map((t) => `<li class="row row--detail"><span class="row-head"><span class="row-title">${esc(t.onde)}</span><span class="row-meta">${esc(t.quando)}</span></span>${t.o_que ? `<span class="row-desc">${esc(t.o_que)}</span>` : ''}</li>`).join('\n')}
          </ul>${site.curriculo ? '<p class="links-line cv-line"><a href="#">Baixar currículo (PDF) ↓</a></p>' : ''}`) : ''}${links.length ? block('contato', 'Contato', `<p class="links-line">${links.join('<span aria-hidden="true"> · </span>')}</p>`) : ''}`;
  };
  const workList = (work) => `<ul class="rows rows--plain work-list">
${(work.projetos || []).filter((w) => w.titulo).map((w) => {
    const link = w.link ? ` <a href="${esc(w.link)}">Ler a história${/^https?:/.test(w.link) ? ' ↗' : ''}</a>` : '';
    return `<li class="row row--detail work" id="${slugify(w.titulo)}">
            <div class="row-head"><h2 class="row-title">${esc(w.titulo)}</h2><span class="row-meta">${esc(w.tipo)}</span></div>
            <p class="row-desc">${esc(w.texto)}</p>${w.resultado || link ? `<p class="work-result">${esc(w.resultado)}${link}</p>` : ''}
          </li>`;
  }).join('\n')}
        </ul>`;
  const blogMain = (posts) => {
    const groups = [];
    for (const p of posts) {
      const label = monthLabel(p.date);
      if (!groups.length || groups[groups.length - 1].label !== label) groups.push({ label, posts: [] });
      groups[groups.length - 1].posts.push(p);
    }
    return `<header class="page-head">
        <h1>Blog</h1>
        <p>Notas curtas do dia a dia e textos mais longos quando a ideia pede. Também por <a href="/feed.xml">RSS</a>.</p>
      </header>
${posts.length ? groups.map((g) => `<section class="block month-group"><h2 class="block-title">${g.label}</h2><ul class="rows">${g.posts.map((p) => postItem(p, true)).join('')}</ul></section>`).join('\n') : '<p class="empty-state">Nenhum post publicado ainda.</p>'}`;
  };
  // imagens do próprio post ficam em data-src até o painel trocar pelo arquivo (evita buscar um endereço que não existe)
  const localImages = (html) => html.replace(/<img([^>]*?) src="(?!https?:|data:|blob:)([^"]*)"/g, '<img$1 data-src="$2"');
  // p: post do formulário + { coverUrl, imageAlt }
  const postMain = (p, author) => {
    const head = p.isNote
      ? `<h1 class="note-heading"><span class="badge">Nota</span> · <time>${fmtLong(p.date)}</time></h1>${p.draft ? '<p class="post-meta"><strong>rascunho</strong></p>' : ''}`
      : `<h1>${esc(p.title) || '<span style="opacity:.4">Título do texto</span>'}</h1>
        <p class="post-meta"><time>${fmtLong(p.date)}</time> · ${p.minutes} min de leitura${p.draft ? ' · <strong>rascunho</strong>' : ''}</p>`;
    const tags = p.tags.length ? `<ul class="tags" aria-label="Tags">${p.tags.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '';
    // o build tira um "# Título" repetido no começo do texto
    const body = p.body.replace(/^\s*#\s+(.+?)\s*\r?\n/, (all, h) => (h.trim().toLowerCase() === p.title.trim().toLowerCase() ? '' : all));
    return `<article class="article${p.isNote ? ' article--nota' : ''}">
        <a class="back-link" href="/blog">← Blog</a>
        ${head}
        ${tags}${p.coverUrl ? `<figure class="article-cover"><img src="${esc(p.coverUrl)}" alt="${esc(p.imageAlt)}"></figure>` : ''}
        <div class="article-body">${localImages(md(body)) || '<p style="opacity:.4">Escreva aqui…</p>'}</div>
      </article>`;
  };

  // troca o trecho entre <!-- site:NOME --> e <!-- /site:NOME -->
  const inject = (html, name, content) => html.replace(new RegExp(`(<!-- site:${name} -->)[\\s\\S]*?(<!-- /site:${name} -->)`), (all, a, b) => `${a}\n${content}\n${b}`);

  window.createLivePreview = function createLivePreview({ readText, root }) {
    const frame = root.querySelector('iframe');
    const pathEl = root.querySelector('[data-live-path]');
    const shells = new Map();
    let css = null;
    let current = { key: null, main: '' };
    let token = 0;

    async function getCss() {
      if (css == null) css = ((await readText('css/style.css').catch(() => '')) || '').replace(/url\("?\.\.\//g, 'url("/');
      return css;
    }
    async function getShell(key) {
      const file = SHELLS[key];
      if (!shells.has(file)) {
        const html = (await readText(file).catch(() => null)) || '<!doctype html><html lang="pt-BR"><head></head><body><div class="site-shell"><main id="conteudo"></main></div></body></html>';
        // sem scripts nem arquivos externos: só o HTML, com o CSS do repositório embutido
        shells.set(file, html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<link[^>]*>/gi, ''));
      }
      return shells.get(file);
    }
    const mainOf = (doc) => doc?.querySelector('main') || doc?.body;

    // monta o HTML da página inteira e mostra; nas atualizações seguintes troca só o <main>, sem piscar
    async function show(key, buildMain, { scrollTo, after, path } = {}) {
      const my = ++token;
      if (pathEl) pathEl.textContent = path || PATHS[key] || '/';
      const doc = frame.contentDocument;
      if (current.key === key && doc && mainOf(doc) && doc.readyState === 'complete') {
        const html = buildMain(mainOf(doc).innerHTML);
        if (html !== current.main) { mainOf(doc).innerHTML = html; current.main = html; after?.(doc); }
        if (scrollTo) doc.getElementById(scrollTo)?.scrollIntoView({ block: 'start' });
        return;
      }
      const [shell, style] = await Promise.all([getShell(key), getCss()]);
      if (my !== token) return;
      const tmp = new DOMParser().parseFromString(shell, 'text/html');
      const html = buildMain(mainOf(tmp).innerHTML);
      mainOf(tmp).innerHTML = html;
      tmp.head.insertAdjacentHTML('beforeend', `<style>${style}</style><style>html{scroll-behavior:auto}a{cursor:default}*,*::before,*::after{animation:none!important;transition:none!important}</style>`);
      tmp.querySelector('.skip-link')?.remove();
      current = { key, main: html };
      frame.onload = () => {
        const d = frame.contentDocument;
        // links não navegam dentro da prévia
        d.addEventListener('click', (e) => { if (e.target.closest('a, button')) e.preventDefault(); });
        after?.(d);
        if (scrollTo) d.getElementById(scrollTo)?.scrollIntoView({ block: 'start' });
      };
      frame.srcdoc = `<!doctype html>${tmp.documentElement.outerHTML}`;
    }

    return {
      toPost,
      home: ({ site, work, posts }, opts) => show('home', (main) => ['intro', homeIntro(site), 'now', homeNow(site), 'work-home', homeWork(work, site), 'latest', homeLatest(posts), 'paluan', paluanBlock(site), 'more', homeMore(site)]
        .reduce((h, v, i, a) => (i % 2 ? h : inject(h, v, a[i + 1])), main), opts),
      sobre: ({ site, work, about }, opts) => show('sobre', (main) => inject(main, 'about', aboutBody(about, work, site)), opts),
      trabalhos: ({ site, work }, opts) => show('trabalhos', (main) => inject(inject(main, 'work', workList(work)), 'paluan', paluanBlock(site)), opts),
      blog: ({ posts }, opts) => show('blog', () => blogMain(posts), opts),
      post: (p, author, opts) => show('post', () => postMain(p, author), { path: p.isNote || !p.slug ? '/blog/…' : `/blog/${p.slug}`, ...opts }),
      reset() { shells.clear(); css = null; current = { key: null, main: '' }; },
    };
  };
})();
