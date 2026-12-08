// Gerador do site: lê posts/*.md e escreve blog/*.html, blog/index.html,
// sitemap.xml e feed.xml, e mantém cabeçalho, rodapé e <head> iguais em todas as páginas
// (trechos entre marcadores <!-- site:... --> de index.html, sobre.html e trabalhos.html).
// Os textos editáveis (início, agora, sobre, trabalhos, redes) vêm de content/, que o painel /admin altera. Uso:
//   node build.js            -> só posts publicados
//   node build.js --drafts   -> inclui rascunhos (draft: true), mas escreve só em .preview/
//                               (nunca nos arquivos que vão ao ar). É o que o "npm run dev" usa.
import { readdir, readFile, writeFile, rm, mkdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';

// erros de conteúdo (cabeçalho inválido, imagem faltando...) saem como uma linha clara, sem rastro técnico
process.on('uncaughtException', (e) => { console.error(`\nErro: ${e.message}\n`); process.exit(1); });

const ROOT = dirname(fileURLToPath(import.meta.url));
const SITE = 'https://erickpaluan.com.br';
const INCLUDE_DRAFTS = process.argv.includes('--drafts');
// Com --drafts tudo é escrito em .preview/, para um rascunho nunca ir parar no commit por engano
const OUT = INCLUDE_DRAFTS ? join(ROOT, '.preview') : ROOT;
const PAGES = ['/', '/sobre', '/trabalhos']; // páginas estáticas que entram no sitemap (endereços sem .html: cleanUrls da Vercel)
const PALUAN = 'https://www.frompaluan.com.br';
const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

// ---------- conteúdo editável (content/) ----------
const readJson = async (file) => {
  try { return JSON.parse(await readFile(join(ROOT, 'content', file), 'utf8')); }
  catch (e) { throw new Error(`content/${file}: ${e.code === 'ENOENT' ? 'arquivo não encontrado' : 'JSON inválido (' + e.message + ')'}.`); }
};
const CONTENT = await readJson('site.json');
const WORK = await readJson('trabalhos.json');
const ABOUT_MD = await readFile(join(ROOT, 'content', 'sobre.md'), 'utf8');
const AUTHOR = CONTENT.nome || 'Erick Paluan'; // nome no topo, nos títulos e no RSS

// ---------- utilidades ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slugify = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const fmtDate = (d) => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' }).format(d);
const isoDay = (d) => d.toISOString().slice(0, 10);
const shortMonth = (d) => MONTHS[d.getUTCMonth()].slice(0, 3).toLowerCase();
const monthYear = (d) => `${shortMonth(d)} ${d.getUTCFullYear()}`; // out 2026
const dayMonth = (d) => `${d.getUTCDate()} ${shortMonth(d)}`; // 13 out
const monthLabel = (d) => `${MONTHS[d.getUTCMonth()]} de ${d.getUTCFullYear()}`;
const plain = (md) => md.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#>*_`~]/g, '').replace(/\s+/g, ' ').trim();
const excerpt = (text, max = 220) => (text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text);

function parseFrontmatter(raw, file) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) throw new Error(`${file}: faltou o cabeçalho (--- ... ---) no topo do arquivo.`);
  const data = {};
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (/^\s+-\s/.test(line)) throw new Error(`${file}: listas com traços não são aceitas. Escreva as tags em uma linha, separadas por vírgula:  tags: ideias, estudos`);
    const i = line.indexOf(':');
    if (i < 0) throw new Error(`${file}: linha inválida no cabeçalho: "${line}"`);
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if (key === 'tags') {
      if (/^\[|\]$/.test(val)) throw new Error(`${file}: tire os colchetes das tags. Escreva em uma linha, separadas por vírgula:  tags: ideias, estudos`);
      val = val.split(',').map((t) => t.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    } else if (key === 'tipo') {
      if (val !== 'nota' && val !== 'texto') throw new Error(`${file}: "tipo" deve ser nota ou texto.`);
    } else if (key === 'draft' || key === 'bg-post') {
      if (val !== 'true' && val !== 'false') throw new Error(`${file}: "${key}" deve ser true ou false.`);
      val = val === 'true';
    } else {
      val = val.replace(/^["']|["']$/g, '');
    }
    data[key] = val;
  }
  return { data, body: raw.slice(m[0].length) };
}

// ids nos títulos (para links diretos como #minha-secao)
marked.use({
  renderer: {
    heading({ tokens, depth: raw, text }) {
      const depth = Math.max(raw, 2); // o h1 da página é o título do post; "# algo" no texto vira h2
      const id = slugify(text);
      const anchor = depth === 2 || depth === 3 ? ` <a class="anchor" href="#${id}" aria-label="Link direto para esta seção">#</a>` : '';
      return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}${anchor}</h${depth}>\n`;
    },
    // imagens do texto: nome simples (foto.jpg) vem de posts/images/ e é otimizada; o resto passa como está
    image({ href, title, text }) {
      const known = currentImages[href];
      const cap = title ? ` data-caption="${esc(title)}"` : '';
      if (known) return `<img src="${known.src}" alt="${esc(text)}" width="${known.width}" height="${known.height}" loading="lazy" decoding="async"${cap}>`;
      return `<img src="${esc(href)}" alt="${esc(text)}" loading="lazy" decoding="async"${cap}>`;
    },
  },
});
let currentImages = {}; // preenchido antes de cada marked.parse

// Imagem sozinha num parágrafo vira <figure> (com <figcaption> se tiver legenda entre aspas)
function renderMarkdown(post) {
  currentImages = post.imgMap || {};
  return marked.parse(post.md)
    .replace(/<p>(<img [^>]*>)<\/p>/g, (all, img) => {
      const cap = img.match(/ data-caption="([^"]*)"/);
      return `<figure>${img.replace(/ data-caption="[^"]*"/, '')}${cap ? `<figcaption>${cap[1]}</figcaption>` : ''}</figure>`;
    })
    .replace(/ data-caption="[^"]*"/g, '');
}

// ---------- peças compartilhadas (fonte única para todas as páginas) ----------
// p = prefixo até a raiz para arquivos (css, js, imagens): '' na raiz, '../' em blog/ e '/' na página 404.
// Links entre páginas são sempre absolutos e sem .html (/trabalhos, /blog, /blog/meu-post).
const headAssets = (p) => `<link rel="icon" href="${p}assets/favicon.svg" type="image/svg+xml">
  <link rel="alternate icon" href="${p}assets/favicon.ico">
  <link rel="apple-touch-icon" href="${p}assets/apple-touch-icon.png">
  <link rel="manifest" href="${p}assets/site.webmanifest">
  <link rel="preload" href="${p}assets/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="alternate" type="application/rss+xml" title="Blog — ${AUTHOR}" href="${p}feed.xml">
  <link rel="stylesheet" href="${p}css/style.css">
  <script src="${p}js/head.js"></script>
  <script src="${p}js/main.js" defer></script>`;

const THEME_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/></svg>';

// current: 'sobre' | 'trabalhos' | 'blog' | null
const NAV_ICONS = {
  sobre: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="8" r="3.6"/><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0"/></svg>',
  trabalhos: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3.5" y="7" width="17" height="12.5" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3.5 12.5h17"/></svg>',
  blog: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 6h14M5 10.5h14M5 15h9M5 19.5h6"/></svg>',
};
// o ícone só aparece no menu hambúrguer
const navLink = (href, label, key, current) => `<a href="${href}"${current === key ? ' aria-current="page"' : ''}><span class="nav-icon">${NAV_ICONS[key]}</span>${label}</a>`;
const siteHeader = (current) => `<header class="site-header">
      <a class="brand" href="/" aria-label="${AUTHOR} — início"><span class="brand-name">${AUTHOR}</span><span class="brand-role">${esc(CONTENT.cargo || 'Designer')}</span></a>
      <nav class="nav" id="menu-principal" aria-label="Navegação principal">
        ${navLink('/sobre', 'Sobre', 'sobre', current)}
        ${navLink('/trabalhos', 'Trabalhos', 'trabalhos', current)}
        ${navLink('/blog', 'Blog', 'blog', current)}
        <button class="menu-theme" type="button">${THEME_ICON}<span data-theme-label>Escuro</span></button>
      </nav>
      <button class="theme-toggle" type="button" aria-label="Alternar tema" title="Alternar tema">${THEME_ICON}</button>
      <button class="menu-toggle" type="button" aria-controls="menu-principal" aria-expanded="false" aria-label="Abrir menu"><span class="menu-icon" aria-hidden="true"></span></button>
    </header>`;

const socialLinks = () => [
  ...(CONTENT.email ? [`<a href="mailto:${esc(CONTENT.email)}">E-mail</a>`] : []),
  ...(CONTENT.redes || []).filter((r) => r.nome && r.url).map((r) => `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.nome)}</a>`),
];

const siteFooter = (p) => `<footer class="site-footer">
      <span>© <span data-year>${new Date().getFullYear()}</span> ${AUTHOR}</span>
      <a href="${p}feed.xml">RSS</a>
    </footer>`;

const THUMB_ICON = '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h6"/></svg>';

const postItem = (post, short = false) => {
  const meta = short ? dayMonth(post.date) : monthYear(post.date);
  return post.isNote ? noteItem(post, meta) : textItem(post, meta);
};

// nota: sem título nem miniatura; o próprio texto (ou um trecho) aparece na lista
// meta: o dado curto à direita ("out 2026" no início, "13 out" na lista do blog, que já agrupa por mês)
const noteItem = (post, meta) => `<li class="row row--nota" data-tipo="nota">
          <a href="/blog/${post.slug}">
            <span class="row-title"><span class="badge">Nota</span> ${esc(post.summary)}${post.draft ? ' <em>(rascunho)</em>' : ''}</span>
            <time class="row-meta" datetime="${isoDay(post.date)}">${meta}</time>
          </a>
        </li>`;

const textItem = (post, meta) => `<li class="row" data-tipo="texto" data-tags="${esc(post.tags.join('|'))}">
          <a href="/blog/${post.slug}">
            <span class="row-title">${esc(post.title)}${post.draft ? ' <em>(rascunho)</em>' : ''}</span>
            <time class="row-meta" datetime="${isoDay(post.date)}">${meta}</time>
          </a>
        </li>`;

// ---------- layout das páginas do blog ----------
// path: endereço da página (sem .html). Sem path, não há canonical nem og:url (caso da 404).
function layout({ title, description, path, type = 'website', noindex = false, current = false, p = '../', ogImage = `${SITE}/assets/opengraph-image.png`, body }) {
  const url = path ? SITE + path : null;
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="${esc(description)}">
  <meta name="theme-color" content="#ffffff">${noindex ? '\n  <meta name="robots" content="noindex">' : ''}
  ${url ? `<link rel="canonical" href="${url}">\n  ` : ''}<meta property="og:type" content="${type}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  ${url ? `<meta property="og:url" content="${url}">\n  ` : ''}<meta property="og:image" content="${ogImage}">${ogImage.endsWith('-og.jpg') ? `
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">` : ''}
  ${headAssets(p)}
  <title>${esc(title)}</title>
</head>
<body>
  <a class="skip-link" href="#conteudo">Pular para o conteúdo</a>
  <div class="site-shell">
    ${siteHeader(current ? 'blog' : null)}
    <main id="conteudo">
${body}
    </main>
    ${siteFooter(p)}
  </div>
</body>
</html>
`;
}

const tagList = (tags) => (tags.length ? `<ul class="tags" aria-label="Tags">${tags.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '');


function postPage(p) {
  const head = p.isNote
    ? `<h1 class="note-heading"><span class="badge">Nota</span> · <time datetime="${isoDay(p.date)}">${fmtDate(p.date)}</time></h1>${p.draft ? '\n        <p class="post-meta"><strong>rascunho</strong></p>' : ''}`
    : `<h1>${esc(p.title)}</h1>
        <p class="post-meta"><time datetime="${isoDay(p.date)}">${fmtDate(p.date)}</time> · ${p.minutes} min de leitura${p.draft ? ' · <strong>rascunho</strong>' : ''}</p>`;
  const body = `      <article class="article${p.isNote ? ' article--nota' : ''}">
        <a class="back-link" href="/blog">← Blog</a>
        ${head}
        ${tagList(p.tags)}${p.image && p.cover ? `
        <figure class="article-cover"><img src="../assets/blog/${p.slug}-cover.webp" width="1200" height="630" alt="${esc(p.imageAlt)}" decoding="async"></figure>` : ''}
        <div class="article-body">
${p.html}
        </div>
      </article>`;
  return layout({ title: `${p.title} — ${AUTHOR}`, description: p.description, path: `/blog/${p.slug}`, type: 'article', noindex: p.draft, ogImage: p.image ? `${SITE}/assets/blog/${p.slug}-og.jpg` : undefined, body });
}

function indexPage(posts) {
  // o filtro só aparece quando há notas e textos ao mesmo tempo
  const hasBoth = posts.some((p) => p.isNote) && posts.some((p) => !p.isNote);
  const filters = hasBoth
    ? `      <div class="tag-filter" hidden role="group" aria-label="Filtrar posts"><button type="button" data-filter="" aria-pressed="true">Tudo</button><button type="button" data-filter="nota" aria-pressed="false">Notas</button><button type="button" data-filter="texto" aria-pressed="false">Textos</button></div>\n`
    : '';
  // posts agrupados por mês, do mais novo para o mais antigo
  const groups = [];
  for (const p of posts) {
    const label = monthLabel(p.date);
    if (!groups.length || groups[groups.length - 1].label !== label) groups.push({ label, posts: [] });
    groups[groups.length - 1].posts.push(p);
  }
  const list = posts.length
    ? groups.map((g) => `      <section class="block month-group">
        <h2 class="block-title">${g.label}</h2>
        <ul class="rows">\n${g.posts.map((p) => '        ' + postItem(p, true)).join('\n')}\n        </ul>
      </section>`).join('\n')
    : '      <p class="empty-state">Nenhum post publicado ainda.</p>';
  const body = `      <header class="page-head">
        <h1>Blog</h1>
        <p>Notas curtas do dia a dia e textos mais longos quando a ideia pede. Também por <a href="../feed.xml">RSS</a>.</p>
${filters}      </header>
${list}`;
  return layout({ title: `Blog — ${AUTHOR}`, description: 'Anotações, aprendizados e reflexões de Erick Paluan sobre design, tecnologia e trabalho.', path: '/blog', current: true, body });
}

// ---------- sitemap e RSS ----------
function sitemap(posts) {
  const latest = posts[0] ? isoDay(posts[0].date) : null;
  const urls = [
    ...PAGES.map((p) => ({ loc: SITE + p })),
    { loc: `${SITE}/blog`, lastmod: latest },
    ...posts.map((p) => ({ loc: `${SITE}/blog/${p.slug}`, lastmod: isoDay(p.updated || p.date) })),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`;
}

function rss(posts) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
  <title>Blog — ${AUTHOR}</title>
  <link>${SITE}/blog</link>
  <atom:link href="${SITE}/feed.xml" rel="self" type="application/rss+xml"/>
  <description>Anotações sobre design, tecnologia e trabalho.</description>
  <language>pt-BR</language>
${posts.map((p) => `  <item>
    <title>${esc(p.title)}</title>
    <link>${SITE}/blog/${p.slug}</link>
    <guid isPermaLink="true">${SITE}/blog/${p.slug}</guid>
    <pubDate>${p.date.toUTCString()}</pubDate>
    <description>${esc(p.description)}</description>${p.tags.map((t) => `\n    <category>${esc(t)}</category>`).join('')}
  </item>`).join('\n')}
</channel>
</rss>
`;
}

// ---------- execução ----------
async function loadPosts() {
  const dir = join(ROOT, 'posts');
  await mkdir(dir, { recursive: true });
  const files = (await readdir(dir)).filter((f) => f.endsWith('.md') && !f.startsWith('_'));
  const posts = [];
  for (const file of files) {
    const { data, body: rawBody } = parseFrontmatter(await readFile(join(dir, file), 'utf8'), file);
    const isNote = data.tipo === 'nota';
    const date = new Date(`${data.date}T12:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date || '') || Number.isNaN(date.getTime())) throw new Error(`${file}: "date" deve ser AAAA-MM-DD (ex.: 2026-10-09).`);
    // notas não precisam de título nem de descrição: usam a data e o próprio texto
    if (!data.title && !isNote) throw new Error(`${file}: falta "title" no cabeçalho.`);
    if (!data.description && !isNote) throw new Error(`${file}: falta "description" no cabeçalho.`);
    const title = data.title || `Nota de ${fmtDate(date)}`;
    // a página já mostra o título como H1: remove um "# Título" repetido no início do corpo
    const body = rawBody.replace(/^\s*#\s+(.+?)\s*\r?\n/, (all, h) => (h.trim().toLowerCase() === title.trim().toLowerCase() ? '' : all));
    const text = plain(body);
    const updated = data.updated ? new Date(`${data.updated}T12:00:00Z`) : null;
    const draft = data.draft === true;
    if (draft && !INCLUDE_DRAFTS) continue;
    posts.push({
      slug: slugify(file.replace(/\.md$/, '')),
      isNote,
      title,
      description: data.description || excerpt(text, 155),
      summary: data.description || excerpt(text),
      tags: data.tags || [],
      date, updated, draft,
      image: data.image || null,
      imageAlt: data['image-alt'] || '',
      cover: data['bg-post'] !== false, // com imagem, a capa grande aparece por padrão; bg-post: false desliga
      minutes: Math.max(1, Math.round(body.split(/\s+/).filter(Boolean).length / 200)),
      md: body,
    });
  }
  const slugs = new Set();
  for (const p of posts) {
    if (p.slug === 'index') throw new Error('O nome "index.md" é reservado.');
    if (slugs.has(p.slug)) throw new Error(`Dois posts geram o mesmo endereço: ${p.slug}`);
    slugs.add(p.slug);
  }
  return posts.sort((a, b) => b.date - a.date);
}

// Substitui o trecho entre <!-- site:NOME --> e <!-- /site:NOME --> pelo conteúdo gerado
const inject = (html, name, content) => {
  const re = new RegExp(`<!-- site:${name} -->[\\s\\S]*?<!-- /site:${name} -->`);
  if (!re.test(html)) throw new Error(`Marcador <!-- site:${name} --> não encontrado.`);
  return html.replace(re, () => `<!-- site:${name} -->\n  ${content}\n  <!-- /site:${name} -->`);
};

// seção no estilo "título pequeno + conteúdo", com bastante espaço entre elas
const HOME_LIMIT = 4;
const seeAll = (total, href, label) => (total > HOME_LIMIT ? `\n        <a class="more" href="${href}">${label}</a>` : '');
const block = (id, title, inner) => `<section class="block" aria-labelledby="${id}">
        <h2 class="block-title" id="${id}">${title}</h2>
        ${inner}
      </section>`;

function homeLatest(published) {
  if (!published.length) return '';
  return block('recentes', 'Blog', `<ul class="rows">
${published.slice(0, HOME_LIMIT).map((p) => '          ' + postItem(p)).join('\n')}
        </ul>${seeAll(published.length, '/blog', 'Ver todos os posts')}`);
}

// ---------- seções geradas a partir de content/ ----------
// marca-texto amarelo: envolve a primeira ocorrência de "destaque" no título com <mark>
const withHighlight = (title, mark) => {
  const t = esc(title);
  if (!mark) return t;
  const m = esc(mark);
  const i = t.indexOf(m);
  return i < 0 ? t : `${t.slice(0, i)}<mark>${m}</mark>${t.slice(i + m.length)}`;
};

// apresentação: um parágrafo só (título + texto do painel, sem destaque)
function homeIntro() {
  const c = CONTENT.inicio || {};
  const text = [c.titulo, c.texto].filter(Boolean).map((t) => esc(t.trim())).join(' ');
  return `<section class="intro">
        <h1 class="visually-hidden">${esc(AUTHOR)}</h1>
        <p>${text || AUTHOR}</p>${c.assinatura ? `
        <p class="hand-sign${handClass()}">${esc(c.assinatura)}</p>` : ''}${introLinks()}
      </section>`;
}

// próximo passo logo na apresentação: Paluan e contato, como links de texto
// currículo em PDF (enviado pelo painel, aba Marca); sem arquivo, o link não aparece
const cvLink = (label) => (CONTENT.curriculo ? `<a href="/${esc(CONTENT.curriculo)}" download="Curriculo-${esc(AUTHOR.replace(/\s+/g, '-'))}.pdf" type="application/pdf">${label} ↓</a>` : '');

function introLinks() {
  const links = [
    `<a href="${PALUAN}" target="_blank" rel="noopener">${esc((CONTENT.paluan || {}).botao || 'Conhecer a Paluan')} ↗</a>`,
    ...(CONTENT.email ? [`<a href="mailto:${esc(CONTENT.email)}">Fale comigo</a>`] : []),
    ...(cvLink() ? [cvLink('Currículo')] : []),
  ];
  return `
        <p class="intro-links">${links.join('<span aria-hidden="true"> · </span>')}</p>`;
}

// nota à mão (Paluan Hand) ao lado de um trabalho: na margem em telas largas, embaixo no celular
const NOTE_ARROW = '<svg class="note-arrow" viewBox="0 0 40 22" aria-hidden="true" focusable="false"><path d="M38 6c-8-4-20-4-30 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M12 6.5 7.5 12.5l7 1.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// letra à mão escolhida no painel: SC (versaletes, padrão) ou LC (minúsculas)
const handClass = () => ((CONTENT.inicio || {}).letra === 'lc' ? ' hand--lc' : '');
const handNote = (nota) => (nota ? `<span class="hand-note${handClass()}">${NOTE_ARROW}<span>${esc(nota)}</span></span>` : '');

function homeNow() {
  const a = CONTENT.agora || {};
  const items = (a.itens || []).filter((i) => i.rotulo || i.texto);
  if (!items.length) return '';
  const when = a.atualizado ? new Date(`${a.atualizado}T12:00:00Z`) : null;
  const note = when && !Number.isNaN(when.getTime()) ? `\n        <p class="block-note">Atualizado em <time datetime="${isoDay(when)}">${fmtDate(when)}</time>.</p>` : '';
  return block('agora', 'Agora', `<ul class="rows rows--plain">
${items.map((i) => `          <li class="row row--label"><span class="row-label">${esc(i.rotulo || '')}</span><span class="row-text">${esc(i.texto || '')}</span></li>`).join('\n')}
        </ul>${note}`);
}

function homeWork() {
  const all = (WORK.projetos || []).filter((w) => w.titulo);
  if (!all.length) return '';
  return block('trabalhos-inicio', 'Trabalhos', `<ul class="rows">
${all.slice(0, HOME_LIMIT).map((w) => `          <li class="row${w.nota ? ' has-note' : ''}"><a href="/trabalhos#${slugify(w.titulo)}"><span class="row-title">${esc(w.titulo)}</span><span class="row-meta">${esc(w.tipo || '')}</span></a>${handNote(w.nota)}</li>`).join('\n')}
        </ul>${seeAll(all.length, '/trabalhos', 'Ver todos os trabalhos')}`);
}

function paluanBlock() {
  const c = CONTENT.paluan || {};
  return block('paluan', 'Paluan', `<p>${esc(c.texto || '')} <a href="${PALUAN}" target="_blank" rel="noopener">${esc(c.botao || 'Conhecer a Paluan')} ↗</a></p>`);
}

function homeMore() {
  const links = socialLinks();
  if (!links.length) return '';
  return block('mais', 'Mais', `<p class="links-line">${links.join('<span aria-hidden="true"> · </span>')}</p>`);
}

function aboutBody() {
  const trail = (WORK.trilha || []).filter((t) => t.onde);
  return `<div class="prose">
${marked.parse(ABOUT_MD)}
        </div>${trail.length ? `
        ${block('trilha', 'Por onde passei', `<ul class="rows rows--plain">
${trail.map((t) => `            <li class="row row--detail"><span class="row-head"><span class="row-title">${esc(t.onde)}</span><span class="row-meta">${esc(t.quando || '')}</span></span>${t.o_que ? `<span class="row-desc">${esc(t.o_que)}</span>` : ''}</li>`).join('\n')}
          </ul>${cvLink() ? `
          <p class="links-line cv-line">${cvLink('Baixar currículo (PDF)')}</p>` : ''}`)}` : ''}${socialLinks().length ? `
        ${block('contato', 'Contato', `<p class="links-line">${socialLinks().join('<span aria-hidden="true"> · </span>')}</p>`)}` : ''}`;
}

function workList() {
  const items = (WORK.projetos || []).filter((w) => w.titulo);
  return `<ul class="rows rows--plain work-list">
${items.map((w) => {
    const external = /^https?:/.test(w.link || '');
    const link = w.link ? ` <a href="${esc(w.link)}"${external ? ' target="_blank" rel="noopener"' : ''}>Ler a história${external ? ' ↗' : ''}</a>` : '';
    return `          <li class="row row--detail work" id="${slugify(w.titulo)}">
            <div class="row-head"><h2 class="row-title">${esc(w.titulo)}</h2><span class="row-meta">${esc(w.tipo || '')}</span></div>
            <p class="row-desc">${esc(w.texto || '')}</p>${w.resultado || link ? `
            <p class="work-result">${esc(w.resultado || '')}${link}</p>` : ''}
          </li>`;
  }).join('\n')}
        </ul>`;
}

async function updateStaticPages(published) {
  const pages = [{ file: 'index.html', current: null }, { file: 'sobre.html', current: 'sobre' }, { file: 'trabalhos.html', current: 'trabalhos' }];
  for (const { file, current } of pages) {
    let html = await readFile(join(ROOT, file), 'utf8');
    html = inject(html, 'head', headAssets(''));
    html = inject(html, 'header', siteHeader(current));
    html = inject(html, 'footer', siteFooter(''));
    if (file === 'index.html') {
      html = inject(html, 'intro', homeIntro());
      html = inject(html, 'now', homeNow());
      html = inject(html, 'work-home', homeWork());
      html = inject(html, 'latest', homeLatest(published));
      html = inject(html, 'paluan', paluanBlock());
      html = inject(html, 'more', homeMore());
    }
    if (file === 'sobre.html') html = inject(html, 'about', aboutBody());
    if (file === 'trabalhos.html') {
      html = inject(html, 'work', workList());
      html = inject(html, 'paluan', paluanBlock());
    }
    await writeFile(join(OUT, file), html);
  }
}

// Página 404: a Vercel a usa para qualquer endereço inexistente, em qualquer profundidade (/a/b/c),
// por isso os arquivos são chamados com caminho absoluto (p = '/').
const ZERO = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8.4" fill="none" stroke="currentColor" stroke-width="3.2"/><path d="M12 3.6a8.4 8.4 0 0 1 0 16.8z" fill="currentColor"/></svg>';
function notFoundPage(published) {
  // lista usada pelo script da página para sugerir "você quis dizer…?"
  const known = [
    { path: '/', label: 'Início', words: ['inicio', 'home'] },
    { path: '/sobre', label: 'Sobre', words: ['sobre', 'about', 'quem-sou'] },
    { path: '/trabalhos', label: 'Trabalhos', words: ['trabalhos', 'projects', 'projetos', 'portfolio'] },
    { path: '/blog', label: 'Blog', words: ['blog', 'artigos', 'posts', 'escritos'] },
    ...published.map((p) => ({ path: `/blog/${p.slug}`, label: p.title, words: [p.slug] })),
  ];
  const body = `      <section class="not-found">
        <p class="nf-code" aria-hidden="true"><span>4</span>${ZERO}<span>4</span></p>
        <h1>Página não encontrada</h1>
        <p class="page-intro nf-text">Esse endereço não existe ou a página mudou de lugar.<span class="nf-path" hidden> Procurei por <code></code>.</span></p>
        <p class="nf-suggest" hidden>Você quis dizer <a href="/"></a>?</p>
        <nav class="home-links" aria-label="Para onde ir">
          <a href="/"><span>Voltar ao início</span><span class="arrow" aria-hidden="true">↗</span></a>
          <a href="/trabalhos"><span>Trabalhos</span><span class="arrow" aria-hidden="true">↗</span></a>
          <a href="/blog"><span>Blog e anotações</span><span class="arrow" aria-hidden="true">↗</span></a>
        </nav>
      </section>
      ${homeLatest(published, '/')}
      <script type="application/json" id="known-pages">${JSON.stringify(known).replace(/</g, '\\u003c')}</script>`;
  return layout({ title: `Página não encontrada — ${AUTHOR}`, description: 'Página não encontrada.', noindex: true, p: '/', body });
}

// Gera, a partir de posts/images/<arquivo>, as versões usadas no site (pasta assets/blog/):
// miniatura 96x96, capa 1200x630 (webp) e imagem de compartilhamento 1200x630 (jpg) para a imagem
// do cabeçalho, e uma versão webp de até 1200 px de largura para cada imagem usada no texto.
const BODY_IMAGE = /^[^/:\\]+\.(jpe?g|png|webp|gif|avif)$/i;
async function processImages(posts) {
  const outDir = join(OUT, 'assets', 'blog');
  const keep = new Set();
  const needed = posts.filter((p) => p.image || [...p.md.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s">]+)/g)].some((m) => BODY_IMAGE.test(m[1])));
  if (needed.length) {
    let sharp;
    try { ({ default: sharp } = await import('sharp')); } catch { throw new Error('Para usar imagens nos posts, rode "npm install" (instala o sharp).'); }
    await mkdir(outDir, { recursive: true });
    const sourceOf = async (post, file) => {
      const src = join(ROOT, 'posts', 'images', file);
      const time = await stat(src).then((st) => st.mtimeMs, () => { throw new Error(`${post.slug}: imagem não encontrada em posts/images/${file}`); });
      return { src, time };
    };
    const isFresh = (dest, time) => stat(dest).then((st) => st.mtimeMs >= time, () => false);
    const variants = [
      ['thumb.webp', (i) => i.resize(96, 96, { fit: 'cover' }).webp({ quality: 80 })],
      ['cover.webp', (i) => i.resize(1200, 630, { fit: 'cover' }).webp({ quality: 80 })],
      ['og.jpg', (i) => i.resize(1200, 630, { fit: 'cover' }).jpeg({ quality: 82, mozjpeg: true })],
    ];
    for (const p of needed) {
      if (p.image) {
        const { src, time } = await sourceOf(p, p.image);
        for (const [suffix, make] of variants) {
          const name = `${p.slug}-${suffix}`;
          keep.add(name);
          const dest = join(outDir, name);
          if (!(await isFresh(dest, time))) await make(sharp(src).rotate()).toFile(dest);
        }
      }
      p.imgMap = {};
      for (const m of p.md.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s">]+)/g)) {
        const file = m[1];
        if (!BODY_IMAGE.test(file) || p.imgMap[file]) continue;
        const { src, time } = await sourceOf(p, file);
        const name = `${p.slug}-img-${slugify(file.replace(/\.[^.]+$/, ''))}.webp`;
        keep.add(name);
        const dest = join(outDir, name);
        if (!(await isFresh(dest, time))) await sharp(src, { animated: true }).rotate().resize({ width: 1200, withoutEnlargement: true }).webp({ quality: 82 }).toFile(dest);
        const meta = await sharp(dest).metadata();
        p.imgMap[file] = { src: `../assets/blog/${name}`, width: meta.width, height: meta.pageHeight || meta.height };
      }
    }
  }
  // remove imagens de posts que não existem mais (ou que são rascunhos fora da pré-visualização)
  try { for (const f of await readdir(outDir)) if (!keep.has(f)) await rm(join(outDir, f)); } catch { /* pasta ainda não existe */ }
}

const posts = await loadPosts();
if (INCLUDE_DRAFTS) await rm(OUT, { recursive: true, force: true }); // prévia sempre começa limpa
await mkdir(OUT, { recursive: true });
await processImages(posts);
for (const p of posts) p.html = renderMarkdown(p);
const blogDir = join(OUT, 'blog');
await mkdir(blogDir, { recursive: true });
for (const f of await readdir(blogDir)) if (f.endsWith('.html')) await rm(join(blogDir, f)); // tudo em blog/ é gerado

for (const p of posts) await writeFile(join(blogDir, `${p.slug}.html`), postPage(p));
await writeFile(join(blogDir, 'index.html'), indexPage(posts));
const published = posts.filter((p) => !p.draft);
await writeFile(join(OUT, 'sitemap.xml'), sitemap(published));
await writeFile(join(OUT, 'feed.xml'), rss(published));
await writeFile(join(OUT, '404.html'), notFoundPage(published));
await updateStaticPages(published);

console.log(`Blog gerado${INCLUDE_DRAFTS ? ' (prévia em .preview/)' : ''}: ${published.length} publicado(s)${posts.length > published.length ? `, ${posts.length - published.length} rascunho(s) na pré-visualização` : ''}.`);
