/* Painel do site pessoal.
 * Roda só no navegador: lê e grava os arquivos do repositório pela API do GitHub,
 * com uma chave de acesso (fine-grained token) que vale só para este repositório.
 * Cada "Salvar" vira um commit. O GitHub Actions gera as páginas (build.js) e a Vercel publica.
 */
(() => {
  'use strict';

  // ---------- configuração ----------
  const OWNER = 'erickpaluan';
  const REPO = 'erickpaluan-site';
  const PREFERRED_BRANCHES = ['dev', 'main'];
  const SITE_URLS = { main: 'https://erickpaluan.com.br', dev: 'https://dev.erickpaluan.com.br' };
  const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
  const COMMIT_TAG = '[painel]';
  const TOKEN_KEY = 'painel.token';
  const BRANCH_KEY = 'painel.branch';

  // ---------- utilidades ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slugify = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const fmtDate = (iso) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return '';
    return new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
  };
  const timeAgo = (date) => {
    const s = Math.round((Date.now() - new Date(date).getTime()) / 1000);
    if (s < 60) return 'agora mesmo';
    if (s < 3600) return `há ${Math.round(s / 60)} min`;
    if (s < 86400) return `há ${Math.round(s / 3600)} h`;
    return new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' }).format(new Date(date));
  };
  const store = {
    get(key) { try { return localStorage.getItem(key) ?? sessionStorage.getItem(key); } catch { return null; } },
    set(key, value, persist = true) {
      try { (persist ? localStorage : sessionStorage).setItem(key, value); (persist ? sessionStorage : localStorage).removeItem(key); } catch { /* sem armazenamento */ }
    },
    remove(key) { try { localStorage.removeItem(key); sessionStorage.removeItem(key); } catch { /* ignora */ } },
  };

  // texto <-> base64 sem estragar acentos
  const bytesToB64 = (bytes) => {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };
  const b64ToBytes = (b64) => Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0));
  const textToB64 = (text) => bytesToB64(new TextEncoder().encode(text));
  const b64ToText = (b64) => new TextDecoder().decode(b64ToBytes(b64));
  const blobToB64 = async (blob) => bytesToB64(new Uint8Array(await blob.arrayBuffer()));
  const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', avif: 'image/avif', ico: 'image/x-icon' };
  const mimeOf = (path) => MIME[(path.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';

  // ---------- avisos e confirmação ----------
  function toast(message, { error = false, ms = 3800 } = {}) {
    const el = document.createElement('div');
    el.className = `toast${error ? ' is-error' : ''}`;
    el.setAttribute('role', error ? 'alert' : 'status');
    el.textContent = message;
    $('#toasts').append(el);
    setTimeout(() => { el.classList.add('is-leaving'); el.addEventListener('animationend', () => el.remove(), { once: true }); }, ms);
  }
  function confirmDialog(title, text, okLabel = 'Confirmar') {
    const dlg = $('#confirm');
    $('#confirm-title').textContent = title;
    $('#confirm-text').textContent = text;
    $('#confirm-ok').textContent = okLabel;
    dlg.returnValue = '';
    dlg.showModal();
    return new Promise((resolve) => dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true }));
  }
  async function busy(button, fn) {
    button.classList.add('is-busy');
    button.disabled = true;
    try { return await fn(); } finally { button.classList.remove('is-busy'); button.disabled = false; }
  }

  // ---------- GitHub ----------
  const state = { token: null, branch: null, tree: new Map(), blobCache: new Map(), posts: [], site: null, work: null, about: '' };

  class GitHubError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }

  async function gh(path, { method = 'GET', body, raw = false } = {}) {
    const res = await fetch(path.startsWith('https://') ? path : API + path, {
      method,
      headers: {
        Authorization: `Bearer ${state.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    if (res.status === 401) { logout('A chave expirou ou foi revogada. Entre de novo.'); throw new GitHubError(401, 'Sem acesso'); }
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.json()).message || ''; } catch { /* sem corpo */ }
      const msg = res.status === 403 && /rate limit/i.test(detail)
        ? 'O GitHub pediu uma pausa (limite de uso). Tente de novo em alguns minutos.'
        : res.status === 403 || res.status === 404
          ? 'A chave não tem permissão para isso. Confira se ela tem Contents: Read and write neste repositório.'
          : `O GitHub respondeu com erro (${res.status}). ${detail}`;
      throw new GitHubError(res.status, msg);
    }
    if (raw) return res;
    return res.status === 204 ? null : res.json();
  }

  async function loadTree() {
    const data = await gh(`/git/trees/${encodeURIComponent(state.branch)}?recursive=1`);
    state.tree = new Map(data.tree.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));
  }
  async function readBlobB64(path) {
    const sha = state.tree.get(path);
    if (!sha) return null;
    if (state.blobCache.has(sha)) return state.blobCache.get(sha);
    const blob = await gh(`/git/blobs/${sha}`);
    state.blobCache.set(sha, blob.content);
    return blob.content;
  }
  async function readText(path) {
    const b64 = await readBlobB64(path);
    return b64 == null ? null : b64ToText(b64);
  }
  const objectUrls = new Map();
  async function imageUrl(path) {
    const sha = state.tree.get(path);
    if (!sha) return null;
    if (objectUrls.has(sha)) return objectUrls.get(sha);
    const b64 = await readBlobB64(path);
    const url = URL.createObjectURL(new Blob([b64ToBytes(b64)], { type: mimeOf(path) }));
    objectUrls.set(sha, url);
    return url;
  }

  // Um commit com vários arquivos: { path, text } | { path, b64 } | { path, remove: true }
  async function commitFiles(files, message, attempt = 1) {
    const ref = await gh(`/git/ref/heads/${encodeURIComponent(state.branch)}`);
    const head = ref.object.sha;
    const headCommit = await gh(`/git/commits/${head}`);
    const entries = [];
    for (const f of files) {
      if (f.remove) {
        if (state.tree.has(f.path)) entries.push({ path: f.path, mode: '100644', type: 'blob', sha: null });
        continue;
      }
      const blob = await gh('/git/blobs', { method: 'POST', body: f.text != null ? { content: f.text, encoding: 'utf-8' } : { content: f.b64, encoding: 'base64' } });
      entries.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    if (!entries.length) return null;
    const tree = await gh('/git/trees', { method: 'POST', body: { base_tree: headCommit.tree.sha, tree: entries } });
    const commit = await gh('/git/commits', { method: 'POST', body: { message: `${COMMIT_TAG} ${message}`, tree: tree.sha, parents: [head] } });
    try {
      await gh(`/git/refs/heads/${encodeURIComponent(state.branch)}`, { method: 'PATCH', body: { sha: commit.sha } });
    } catch (e) {
      // alguém (o próprio GitHub Actions) gravou no meio do caminho: refaz em cima da versão nova
      if (e.status === 422 && attempt < 3) return commitFiles(files, message, attempt + 1);
      throw e;
    }
    await loadTree();
    watchPublish(commit.sha);
    return commit.sha;
  }

  // ---------- status da publicação ----------
  let watchTimer = null;
  function setStatus(kind, text) {
    $('#status-strip').hidden = !text;
    $('#status-dot').className = `dot${kind ? ` is-${kind}` : ''}`;
    $('#status-text').textContent = text || '';
  }
  async function watchPublish(sha) {
    clearTimeout(watchTimer);
    setStatus('running', 'Salvo. O GitHub está gerando as páginas…');
    const started = Date.now();
    const tick = async () => {
      try {
        const runs = await gh(`/actions/runs?branch=${encodeURIComponent(state.branch)}&per_page=10`);
        const run = runs.workflow_runs.find((r) => r.head_sha === sha);
        if (run && run.status === 'completed') {
          if (run.conclusion === 'success') {
            setStatus('ok', `Páginas geradas. A Vercel coloca no ar em instantes.`);
            await loadTree().catch(() => {});
            setTimeout(() => setStatus(null, ''), 15000);
          } else {
            setStatus('fail', 'A geração das páginas falhou. Veja os detalhes em Publicação.');
          }
          if (currentTab === 'publicacao') renderTimeline();
          return;
        }
      } catch (e) {
        if (e.status === 403 || e.status === 404) { setStatus('ok', 'Salvo. A publicação leva um ou dois minutos.'); setTimeout(() => setStatus(null, ''), 12000); return; }
      }
      if (Date.now() - started > 5 * 60 * 1000) { setStatus(null, ''); return; }
      watchTimer = setTimeout(tick, 5000);
    };
    watchTimer = setTimeout(tick, 4000);
  }

  // ---------- cabeçalho dos posts (mesmas regras do build.js) ----------
  const FIELD_ORDER = ['title', 'tipo', 'date', 'updated', 'description', 'tags', 'image', 'image-alt', 'bg-post', 'draft'];
  function parsePost(raw) {
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
    if (!m) return { data: {}, body: raw };
    const data = {};
    for (const line of m[1].split(/\r?\n/)) {
      if (!line.trim() || line.trim().startsWith('#')) continue;
      const i = line.indexOf(':');
      if (i < 0) continue;
      const key = line.slice(0, i).trim();
      let val = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
      if (key === 'tags') val = val.split(',').map((t) => t.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
      else if (key === 'draft' || key === 'bg-post') val = val === 'true';
      data[key] = val;
    }
    return { data, body: raw.slice(m[0].length).replace(/^\s*\n/, '') };
  }
  function serializePost(data, body) {
    const clean = (v) => String(v).replace(/[\r\n]+/g, ' ').trim();
    const lines = [];
    for (const key of FIELD_ORDER) {
      const v = data[key];
      if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
      if (key === 'bg-post' && v === true) continue; // padrão
      if (key === 'draft' && v === false) continue;
      lines.push(`${key}: ${Array.isArray(v) ? v.map(clean).join(', ') : typeof v === 'boolean' ? String(v) : clean(v)}`);
    }
    return `---\n${lines.join('\n')}\n---\n\n${body.replace(/\s+$/, '')}\n`;
  }
  const plainText = (md) => md.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#>*_`~]/g, '').replace(/\s+/g, ' ').trim();

  // ---------- imagens (redimensionar no navegador antes de enviar) ----------
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Não consegui abrir essa imagem.'));
      img.src = src;
    });
  }
  async function fileToImage(file) {
    if (!file.type.startsWith('image/')) throw new Error('Esse arquivo não é uma imagem.');
    const url = URL.createObjectURL(file);
    try { return await loadImage(url); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  // fit: 'contain' (só reduz) ou 'cover' (recorta no centro para w x h). zoom > 1 aproxima no recorte.
  function drawTo(img, w, h, { fit = 'cover', zoom = 1, background = null } = {}) {
    const sw = img.naturalWidth || img.width || 512, sh = img.naturalHeight || img.height || 512; // SVG sem tamanho: 512
    let cw = w, ch = h;
    if (fit === 'contain') { const k = Math.min(1, w / sw, h / sh); cw = Math.round(sw * k); ch = Math.round(sh * k); }
    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, cw, ch); }
    if (fit === 'contain') { ctx.drawImage(img, 0, 0, cw, ch); return canvas; }
    const scale = Math.max(cw / sw, ch / sh) * zoom;
    const dw = sw * scale, dh = sh * scale;
    ctx.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
    return canvas;
  }
  const canvasBlob = (canvas, type, quality) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Não consegui gerar a imagem.'))), type, quality));
  async function prepared(canvas, type = 'image/webp', quality = 0.85) {
    const blob = await canvasBlob(canvas, type, quality);
    return { b64: await blobToB64(blob), url: URL.createObjectURL(blob) };
  }

  // ---------- navegação ----------
  let currentTab = 'posts';
  const panels = () => $$('[data-panel]');
  let currentPanel = 'posts';
  function showPanel(name) {
    currentPanel = name;
    panels().forEach((p) => { p.hidden = p.dataset.panel !== name; });
    window.scrollTo(0, 0);
    refreshLive();
  }

  // ---------- prévia ao vivo ----------
  // coluna da direita com a página do site; liga e desliga no topo e lembra a escolha neste aparelho
  const live = window.createLivePreview({ readText, root: $('#live') });
  let liveOn = store.get('painel.previa') !== 'off';
  let liveTimer = 0;
  const LIVE_PANELS = ['posts', 'editor', 'paginas'];
  function setLive(on) {
    liveOn = on;
    store.set('painel.previa', on ? 'on' : 'off');
    $('#live-toggle').checked = on;
    refreshLive();
  }
  // barra fixa de baixo no celular: onde há botão de salvar
  const DOCK_PANELS = ['editor', 'paginas', 'marca'];
  function refreshLive() {
    document.body.classList.toggle('has-dock', DOCK_PANELS.includes(currentPanel));
    const active = liveOn && LIVE_PANELS.includes(currentPanel) && !!state.site;
    $('#content').classList.toggle('has-live', active);
    $('#live').hidden = !active;
    $('#live-open').hidden = !active;
    if (!active) { $('#live').classList.remove('is-open'); return; }
    if (currentPanel === 'posts') live.blog({ posts: state.posts.filter((p) => !p.data.draft).map(live.toPost) });
    if (currentPanel === 'editor') editor.showLive();
    if (currentPanel === 'paginas') pages.showLive();
  }
  // atualiza enquanto digita (com uma pausa curta para não pesar)
  const scheduleLive = () => { clearTimeout(liveTimer); liveTimer = setTimeout(refreshLive, 120); };
  ['input', 'change'].forEach((ev) => $('#content').addEventListener(ev, scheduleLive));
  $('#content').addEventListener('click', (e) => { if (e.target.closest('button')) scheduleLive(); });
  $('#live-toggle').addEventListener('change', (e) => setLive(e.target.checked));
  $('#live-toggle').checked = liveOn;
  $$('#live [data-device]').forEach((b) => b.addEventListener('click', () => {
    $$('#live [data-device]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    $('#live').dataset.device = b.dataset.device;
  }));
  // no celular a prévia abre por cima, num botão
  $('#live-open').addEventListener('click', () => { $('#live').classList.add('is-open'); refreshLive(); });
  $('#live-close').addEventListener('click', () => $('#live').classList.remove('is-open'));

  // celular: a versão do site sai do topo e vai para Publicação
  const branchEl = $('.branch');
  const branchHome = branchEl.parentElement;
  const narrow = window.matchMedia('(max-width: 560px)');
  const placeBranch = () => { (narrow.matches ? $('#pub-branch-slot') : branchHome).append(branchEl); if (!narrow.matches) branchHome.prepend($('.live-switch'), branchEl); };
  narrow.addEventListener('change', placeBranch);
  placeBranch();

  // abas: um degradê na borda avisa que dá para rolar para o lado
  const tabsEl = $('.tabs');
  const tabsFade = () => {
    tabsEl.classList.toggle('fade-end', tabsEl.scrollLeft + tabsEl.clientWidth < tabsEl.scrollWidth - 2);
    tabsEl.classList.toggle('fade-start', tabsEl.scrollLeft > 2);
  };
  tabsEl.addEventListener('scroll', tabsFade, { passive: true });
  window.addEventListener('resize', tabsFade);
  tabsFade();
  async function goTab(tab, { force = false } = {}) {
    if (!force && editor.isDirty() && !(await confirmDialog('Sair sem salvar?', 'As mudanças deste post vão se perder.', 'Sair sem salvar'))) return;
    editor.reset();
    currentTab = tab;
    $$('.tab').forEach((t) => (t.dataset.tab === tab ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current')));
    $(`.tab[data-tab="${tab}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    showPanel(tab);
    if (location.hash !== `#${tab}`) history.replaceState(null, '', `#${tab}`);
    if (tab === 'publicacao') renderTimeline();
    if (tab === 'marca') brand.render();
  }

  // ---------- POSTS ----------
  let postFilter = 'todos';
  async function loadPosts() {
    const paths = [...state.tree.keys()].filter((p) => /^posts\/[^/]+\.md$/.test(p) && !p.split('/').pop().startsWith('_'));
    const posts = await Promise.all(paths.map(async (path) => {
      const raw = await readText(path);
      const { data, body } = parsePost(raw);
      const slug = slugify(path.split('/').pop().replace(/\.md$/, ''));
      return { path, slug, data, body };
    }));
    state.posts = posts.sort((a, b) => (b.data.date || '').localeCompare(a.data.date || ''));
  }
  function renderPostList() {
    const list = $('#post-rows');
    const items = state.posts.filter((p) => postFilter === 'todos' || (postFilter === 'rascunho') === !!p.data.draft);
    $('#posts-empty').hidden = items.length > 0;
    list.hidden = !items.length;
    list.innerHTML = items.map((p) => {
      const isNote = p.data.tipo === 'nota';
      const title = isNote ? plainText(p.body).slice(0, 140) || 'Nota sem texto' : p.data.title || 'Sem título';
      // uma linha por post, como no blog: título à esquerda; rascunho e data à direita
      return `<li class="post-row"><button type="button" data-slug="${esc(p.slug)}">
        <span class="row-title">${isNote ? '<span class="row-kind">Nota</span> ' : ''}${esc(title)}</span>
        <span class="row-meta">${p.data.draft ? '<span class="row-draft">Rascunho</span> · ' : ''}${esc(fmtDate(p.data.date))}</span>
      </button></li>`;
    }).join('');
  }
  function postsSkeleton() {
    $('#post-rows').hidden = false;
    $('#posts-empty').hidden = true;
    $('#post-rows').innerHTML = '<li class="skeleton"></li><li class="skeleton"></li><li class="skeleton"></li>';
  }

  // ---------- EDITOR ----------
  const editor = (() => {
    const form = $('#editor');
    const f = {
      title: $('#f-title'), body: $('#f-body'), date: $('#f-date'), slug: $('#f-slug'), description: $('#f-description'),
      tags: $('#f-tags'), alt: $('#f-image-alt'), bgPost: $('#f-bg-post'), draft: $('#f-draft'),
    };
    let current = null;   // post sendo editado (null = novo)
    let snapshot = '';
    let slugTouched = false;
    let cover = null;     // { name, b64, url } nova capa | { existing: 'arquivo.jpg', url } | null
    let pendingImages = new Map(); // nome -> { b64, url } imagens novas do texto
    let previewOn = false;

    const kind = () => (form.tipo.value === 'nota' ? 'nota' : 'texto');
    // título e texto crescem junto com o conteúdo, sem barra de rolagem interna
    const autosize = (el) => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; };
    [f.title, f.body].forEach((el) => el.addEventListener('input', () => autosize(el)));
    f.title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); f.body.focus(); } });
    window.addEventListener('resize', () => { if (!$('[data-panel="editor"]').hidden) { autosize(f.title); autosize(f.body); } });
    const serializeForm = () => JSON.stringify([kind(), f.title.value, f.body.value, f.date.value, f.slug.value, f.description.value, f.tags.value, f.alt.value, f.bgPost.checked, f.draft.checked, cover?.name || cover?.existing || '']);

    function setKind(k) {
      form.tipo.value = k;
      form.classList.toggle('is-note-mode', k === 'nota');
      f.body.placeholder = k === 'nota' ? 'O que aconteceu hoje? Uma ou duas frases já bastam.' : 'Escreva aqui. Uma linha em branco separa os parágrafos.';
      autoSlug();
    }
    function autoSlug() {
      if (current || slugTouched) return;
      f.slug.value = kind() === 'nota' ? uniqueSlug(`nota-${f.date.value || today()}`) : uniqueSlug(slugify(f.title.value) || '');
    }
    function uniqueSlug(base) {
      if (!base) return '';
      let s = base, n = 2;
      while (state.tree.has(`posts/${s}.md`)) s = `${base}-${n++}`;
      return s;
    }
    function updateCount() { $('#desc-count').textContent = f.description.value.length; }
    function showCover() {
      const img = $('#cover-img');
      img.hidden = !cover;
      $('#cover-pick').hidden = !!cover;
      $('#cover-actions').hidden = !cover;
      if (cover) img.src = cover.url;
    }

    async function open(post, newKind = 'texto') {
      current = post;
      slugTouched = false;
      pendingImages = new Map();
      cover = null;
      const d = post?.data || {};
      setKind(post ? (d.tipo === 'nota' ? 'nota' : 'texto') : newKind);
      f.title.value = d.title || '';
      f.body.value = post?.body || '';
      f.date.value = d.date || today();
      f.description.value = d.description || '';
      f.tags.value = (d.tags || []).join(', ');
      f.alt.value = d['image-alt'] || '';
      f.bgPost.checked = d['bg-post'] !== false;
      f.draft.checked = post ? !!d.draft : false;
      f.slug.value = post ? post.slug : '';
      f.slug.readOnly = !!post;
      $('#slug-hint').textContent = post ? 'O endereço não muda depois de criado, para não quebrar links.' : 'Sugerido a partir do título. Pode ajustar antes de salvar.';
      $('#editor-delete').hidden = !post;
      if (!post) autoSlug();
      updateCount();
      setPreview(false);
      showCover();
      if (d.image) {
        cover = { existing: d.image, url: '' };
        showCover();
        imageUrl(`posts/images/${d.image}`).then((url) => { if (cover?.existing === d.image && url) { cover.url = url; showCover(); } }).catch(() => {});
      }
      showPanel('editor');
      autosize(f.title);
      autosize(f.body);
      snapshot = serializeForm();
      const first = post || newKind === 'nota' ? f.body : f.title;
      first.focus({ preventScroll: true });
      if (post) f.body.setSelectionRange(0, 0);
      window.scrollTo(0, 0);
    }

    function reset() { current = null; snapshot = ''; }
    const isDirty = () => !!snapshot && serializeForm() !== snapshot;

    // prévia: resolve imagens novas (ainda não salvas) e as que já estão no repositório
    async function renderPreview() {
      const el = $('#preview');
      const md = (kind() === 'texto' && f.title.value ? `# ${f.title.value}\n\n` : '') + f.body.value;
      // monta num <template> (lá as imagens não carregam) e troca os nomes de arquivo antes de mostrar
      const tpl = document.createElement('template');
      tpl.innerHTML = window.marked ? window.marked.parse(md) : `<pre>${esc(md)}</pre>`;
      const later = [];
      for (const img of $$('img', tpl.content)) {
        const src = img.getAttribute('src') || '';
        if (/^(https?:|data:|blob:)/.test(src)) continue;
        if (pendingImages.has(src)) { img.src = pendingImages.get(src).url; continue; }
        img.setAttribute('src', 'data:image/gif;base64,R0lGODlhAQABAAAAACw=');
        later.push([img, src]);
      }
      el.replaceChildren(tpl.content);
      for (const [img, src] of later) imageUrl(`posts/images/${src}`).then((url) => { if (url) img.src = url; }).catch(() => {});
    }
    function setPreview(on) {
      previewOn = on;
      $('#preview-toggle').setAttribute('aria-pressed', String(on));
      $('#preview-toggle').textContent = on ? 'Voltar a escrever' : 'Ver prévia';
      $('#preview').hidden = !on;
      f.body.closest('.field').hidden = on;
      if (on) renderPreview(); else autosize(f.body);
    }

    // barra de formatação
    function wrap(before, after = before, placeholder = 'texto') {
      const t = f.body, s = t.selectionStart, e = t.selectionEnd;
      const sel = t.value.slice(s, e) || placeholder;
      t.setRangeText(before + sel + after, s, e, 'end');
      t.setSelectionRange(s + before.length, s + before.length + sel.length);
      t.focus();
      t.dispatchEvent(new Event('input'));
    }
    function prefixLines(prefix) {
      const t = f.body;
      const s = t.value.lastIndexOf('\n', t.selectionStart - 1) + 1;
      const e = t.selectionEnd;
      const block = t.value.slice(s, e) || 'texto';
      t.setRangeText(block.split('\n').map((l) => prefix + l).join('\n'), s, e, 'end');
      t.focus();
      t.dispatchEvent(new Event('input'));
    }
    const actions = {
      bold: () => wrap('**'),
      italic: () => wrap('_'),
      h2: () => prefixLines('## '),
      list: () => prefixLines('- '),
      quote: () => prefixLines('> '),
      link: () => wrap('[', '](https://)', 'texto do link'),
      image: () => $('#body-image-input').click(),
    };
    $('.md-toolbar').addEventListener('click', (e) => {
      const b = e.target.closest('[data-md]');
      if (b) actions[b.dataset.md]();
    });
    f.body.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'b') { e.preventDefault(); actions.bold(); }
      if (k === 'i') { e.preventDefault(); actions.italic(); }
      if (k === 'k') { e.preventDefault(); actions.link(); }
    });

    async function addBodyImage(file) {
      try {
        const img = await fileToImage(file);
        const base = slugify(file.name.replace(/\.[^.]+$/, '')) || 'imagem';
        let name = `${base}.webp`, n = 2;
        while (pendingImages.has(name) || state.tree.has(`posts/images/${name}`)) name = `${base}-${n++}.webp`;
        pendingImages.set(name, await prepared(drawTo(img, 2000, 2000, { fit: 'contain' })));
        const t = f.body;
        const before = t.value.slice(0, t.selectionStart);
        const sep = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
        t.setRangeText(`${sep}![Descreva a imagem](${name} "Legenda opcional")\n\n`, t.selectionStart, t.selectionEnd, 'end');
        t.focus();
        toast('Imagem pronta. Ela é enviada quando você salvar.');
        if (previewOn) renderPreview();
      } catch (err) { toast(err.message, { error: true }); }
    }
    $('#body-image-input').addEventListener('change', (e) => { const file = e.target.files[0]; e.target.value = ''; if (file) addBodyImage(file); });
    f.body.addEventListener('paste', (e) => {
      const file = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'));
      if (file) { e.preventDefault(); addBodyImage(file); }
    });
    f.body.addEventListener('drop', (e) => {
      const file = [...(e.dataTransfer?.files || [])].find((x) => x.type.startsWith('image/'));
      if (file) { e.preventDefault(); addBodyImage(file); }
    });

    // capa
    async function pickCover(file) {
      try {
        const img = await fileToImage(file);
        const p = await prepared(drawTo(img, 2400, 2400, { fit: 'contain' }));
        cover = { name: 'new', ...p };
        showCover();
        if (!f.alt.value) f.alt.focus();
      } catch (err) { toast(err.message, { error: true }); }
    }
    $('#cover-pick').addEventListener('click', () => $('#cover-input').click());
    $('#cover-change').addEventListener('click', () => $('#cover-input').click());
    $('#cover-remove').addEventListener('click', () => { cover = null; showCover(); });
    $('#cover-input').addEventListener('change', (e) => { const file = e.target.files[0]; e.target.value = ''; if (file) pickCover(file); });
    const coverBox = $('#cover');
    coverBox.addEventListener('dragover', (e) => { e.preventDefault(); coverBox.classList.add('is-drop'); });
    coverBox.addEventListener('dragleave', () => coverBox.classList.remove('is-drop'));
    coverBox.addEventListener('drop', (e) => {
      e.preventDefault(); coverBox.classList.remove('is-drop');
      const file = [...(e.dataTransfer?.files || [])].find((x) => x.type.startsWith('image/'));
      if (file) pickCover(file);
    });

    // campos
    form.addEventListener('change', (e) => { if (e.target.name === 'tipo') setKind(kind()); });
    f.title.addEventListener('input', autoSlug);
    f.date.addEventListener('change', autoSlug);
    f.slug.addEventListener('input', () => { slugTouched = true; });
    f.slug.addEventListener('blur', () => { if (!f.slug.readOnly) f.slug.value = slugify(f.slug.value); });
    f.description.addEventListener('input', updateCount);
    $('#preview-toggle').addEventListener('click', () => setPreview(!previewOn));
    $('#editor-back').addEventListener('click', () => goTab('posts'));

    async function save() {
      const k = kind();
      const slug = current ? current.slug : slugify(f.slug.value);
      const body = f.body.value.trim();
      const problems = [];
      if (k === 'texto' && !f.title.value.trim()) problems.push('Dê um título ao texto.');
      if (!body) problems.push(k === 'nota' ? 'Escreva a nota.' : 'Escreva o texto.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date.value)) problems.push('Escolha a data.');
      if (!slug) problems.push('Defina o endereço do post.');
      if (!current && state.tree.has(`posts/${slug}.md`)) problems.push('Já existe um post com esse endereço.');
      if (problems.length) { toast(problems[0], { error: true }); return; }

      const files = [];
      let image = null;
      if (cover?.existing) image = cover.existing;
      if (cover?.b64) {
        let name = `${slug}-capa.webp`, n = 2;
        while (state.tree.has(`posts/images/${name}`) && current?.data.image !== name) name = `${slug}-capa-${n++}.webp`;
        files.push({ path: `posts/images/${name}`, b64: cover.b64 });
        image = name;
      }
      // só envia as imagens novas que continuam no texto
      for (const [name, img] of pendingImages) if (body.includes(`(${name}`)) files.push({ path: `posts/images/${name}`, b64: img.b64 });

      const description = f.description.value.trim() || (k === 'texto' ? plainText(body).slice(0, 155) : '');
      const data = {
        ...(current?.data || {}),
        title: k === 'texto' ? f.title.value.trim() : (current?.data.title || ''),
        tipo: k === 'nota' ? 'nota' : '',
        date: f.date.value,
        description,
        tags: k === 'texto' ? f.tags.value.split(',').map((t) => t.trim()).filter(Boolean) : [],
        image: image || '',
        'image-alt': image ? f.alt.value.trim() : '',
        'bg-post': f.bgPost.checked,
        draft: f.draft.checked,
      };
      if (k === 'nota' && !current?.data.title) delete data.title;
      files.unshift({ path: `posts/${slug}.md`, text: serializePost(data, body) });

      const label = k === 'nota' ? `nota de ${fmtDate(f.date.value)}` : `"${data.title}"`;
      await busy($('#editor-save'), async () => {
        await commitFiles(files, `${current ? 'Atualiza' : 'Cria'} ${label}${data.draft ? ' (rascunho)' : ''}`);
        await loadPosts();
        renderPostList();
        current = state.posts.find((p) => p.slug === slug) || { path: `posts/${slug}.md`, slug, data, body };
        pendingImages = new Map();
        if (cover?.b64) cover = { existing: image, url: cover.url };
        f.slug.value = slug;
        f.slug.readOnly = true;
        $('#editor-delete').hidden = false;
        snapshot = serializeForm();
        toast(data.draft ? 'Rascunho salvo. Ele não aparece no site.' : 'Salvo. Vai ao ar em um ou dois minutos.');
      });
    }
    form.addEventListener('submit', (e) => { e.preventDefault(); save().catch((err) => toast(err.message, { error: true })); });

    $('#editor-delete').addEventListener('click', async () => {
      if (!current) return;
      const ok = await confirmDialog('Apagar este post?', 'Ele sai do site e do blog. Dá para recuperar pelo histórico do GitHub, mas não por aqui.', 'Apagar post');
      if (!ok) return;
      await busy($('#editor-delete'), async () => {
        await commitFiles([{ path: current.path, remove: true }], `Apaga ${current.data.title ? `"${current.data.title}"` : `nota de ${fmtDate(current.data.date)}`}`);
        await loadPosts();
        toast('Post apagado.');
        await goTab('posts', { force: true });
        renderPostList();
      }).catch((err) => toast(err.message, { error: true }));
    });

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !$('[data-panel="editor"]').hidden) { e.preventDefault(); form.requestSubmit(); }
    });

    // prévia ao vivo do post como vai ficar no site
    function showLive() {
      const tags = f.tags.value.split(',').map((t) => t.trim()).filter(Boolean);
      const p = live.toPost({ slug: f.slug.value, data: { tipo: kind(), title: kind() === 'texto' ? f.title.value : '', date: f.date.value, tags: kind() === 'texto' ? tags : [], draft: f.draft.checked }, body: f.body.value });
      if (kind() === 'texto' && !f.title.value) p.title = '';
      p.coverUrl = cover?.url && f.bgPost.checked ? cover.url : '';
      p.imageAlt = f.alt.value;
      live.post(p, state.site?.nome || 'Erick Paluan', {
        after(doc) {
          for (const img of doc.querySelectorAll('.article-body img[data-src]')) {
            const src = img.dataset.src;
            if (pendingImages.has(src)) { img.src = pendingImages.get(src).url; continue; }
            imageUrl(`posts/images/${src}`).then((url) => { if (url) img.src = url; }).catch(() => {});
          }
        },
      });
    }
    return { open, reset, isDirty, showLive };
  })();

  $('#new-note').addEventListener('click', () => editor.open(null, 'nota'));
  $('#new-text').addEventListener('click', () => editor.open(null, 'texto'));
  $('#post-rows').addEventListener('click', (e) => {
    const b = e.target.closest('[data-slug]');
    if (b) editor.open(state.posts.find((p) => p.slug === b.dataset.slug));
  });
  $$('.filters .chip').forEach((chip) => chip.addEventListener('click', () => {
    postFilter = chip.dataset.filter;
    $$('.filters .chip').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    renderPostList();
  }));

  // ---------- PÁGINAS ----------
  const ICONS = {
    up: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 10l4-4 4 4"/></svg>',
    down: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 6l4 4 4-4"/></svg>',
    remove: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
  };
  // lista editável genérica: fields = [{ key, label, type?, rows? }]
  // collapse = { title, meta }: cada item vira uma linha (título à esquerda, dado à direita) que abre ao clicar
  function repeater(container, items, fields, { cols = '', blank = {}, collapse = null } = {}) {
    const open = new Set();
    const head = (item, i) => (collapse ? `<button type="button" class="repeat-head" data-act="toggle" aria-expanded="${open.has(item)}">
          <span class="row-title">${esc(item[collapse.title] || 'Sem título')}</span><span class="row-meta">${esc(item[collapse.meta] || '')}</span>
        </button>` : '');
    const render = () => {
      container.classList.toggle('is-collapsible', !!collapse);
      container.innerHTML = items.map((item, i) => `<div class="repeat-item${collapse && !open.has(item) ? ' is-closed' : ''}" data-i="${i}">
        ${head(item, i)}<div class="repeat-fields ${cols}">${fields.map((fd) => `<label class="field"><span class="${fd.hideLabel ? 'visually-hidden' : 'field-label'}">${esc(fd.label)}</span>${fd.rows
          ? `<textarea rows="${fd.rows}" data-key="${fd.key}" placeholder="${esc(fd.placeholder || '')}">${esc(item[fd.key])}</textarea>`
          : `<input type="${fd.type || 'text'}" data-key="${fd.key}" value="${esc(item[fd.key])}" placeholder="${esc(fd.placeholder || '')}">`}</label>`).join('')}</div>
        <div class="repeat-tools">
          <button type="button" class="icon-btn" data-act="up" aria-label="Subir" ${i === 0 ? 'disabled' : ''}>${ICONS.up}</button>
          <button type="button" class="icon-btn" data-act="down" aria-label="Descer" ${i === items.length - 1 ? 'disabled' : ''}>${ICONS.down}</button>
          <button type="button" class="icon-btn is-danger" data-act="remove" aria-label="Remover">${ICONS.remove}</button>
        </div>
      </div>`).join('');
    };
    container.addEventListener('input', (e) => {
      const row = e.target.closest('[data-i]');
      if (row && e.target.dataset.key) {
        items[+row.dataset.i][e.target.dataset.key] = e.target.value;
        // mantém a linha do título em dia enquanto digita
        if (collapse && [collapse.title, collapse.meta].includes(e.target.dataset.key)) {
          const it = items[+row.dataset.i];
          row.querySelector('.repeat-head .row-title').textContent = it[collapse.title] || 'Sem título';
          row.querySelector('.repeat-head .row-meta').textContent = it[collapse.meta] || '';
        }
      }
    });
    container.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const i = +b.closest('[data-i]').dataset.i;
      if (b.dataset.act === 'toggle') { if (open.has(items[i])) open.delete(items[i]); else open.add(items[i]); }
      if (b.dataset.act === 'remove') items.splice(i, 1);
      if (b.dataset.act === 'up' && i > 0) [items[i - 1], items[i]] = [items[i], items[i - 1]];
      if (b.dataset.act === 'down' && i < items.length - 1) [items[i + 1], items[i]] = [items[i], items[i + 1]];
      render();
    });
    render();
    return { add() { const it = { ...blank }; items.push(it); open.add(it); render(); const last = container.lastElementChild; last?.querySelector('input, textarea')?.focus(); }, render };
  }

  const pages = (() => {
    let snapshot = '';
    let reps = {};
    const val = (id) => $(id).value;
    // prévia do parágrafo de abertura, igual ao site (primeira frase + continuação)
    function titlePreview() {
      const el = $('#p-intro-preview');
      if (el) el.textContent = [val('#p-titulo').trim(), val('#p-texto').trim()].filter(Boolean).join(' ') || 'Escreva a apresentação acima.';
    }
    // subnavegação: mostra uma parte do site por vez
    function showSub(key) {
      document.querySelectorAll('.subnav button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sub === key)));
      document.querySelectorAll('[data-panel="paginas"] .card[data-sub]').forEach((c) => { c.hidden = c.dataset.sub !== key; });
    }
    $('.subnav').addEventListener('click', (e) => { const b = e.target.closest('button[data-sub]'); if (b) showSub(b.dataset.sub); });
    showSub('inicio');
    // linha fina embaixo do topo só depois de rolar, como no site
    const topbar = $('.topbar');
    addEventListener('scroll', () => topbar.classList.toggle('is-scrolled', scrollY > 4), { passive: true });
    function fill() {
      const s = state.site, w = state.work;
      s.inicio ||= {}; s.agora ||= { itens: [] }; s.agora.itens ||= []; s.paluan ||= {}; s.redes ||= [];
      w.trilha ||= []; w.projetos ||= [];
      $('#p-titulo').value = s.inicio.titulo || '';
      $('#p-texto').value = s.inicio.texto || '';
      $('#p-agora-data').value = s.agora.atualizado || '';
      $('#p-paluan-texto').value = s.paluan.texto || '';
      $('#p-paluan-botao').value = s.paluan.botao || '';
      $('#p-email').value = s.email || '';
      $('#p-sobre').value = state.about;
      reps.agora = repeater($('#p-agora'), s.agora.itens, [{ key: 'rotulo', label: 'Rótulo', placeholder: 'Lendo' }, { key: 'texto', label: 'Texto', placeholder: 'o que você está lendo agora' }], { cols: 'cols-2' });
      reps.trilha = repeater($('#p-trilha'), w.trilha, [{ key: 'quando', label: 'Quando', placeholder: 'ano' }, { key: 'onde', label: 'Onde', placeholder: 'Empresa' }, { key: 'o_que', label: 'O que fez' }], { cols: 'cols-3' });
      reps.projetos = repeater($('#p-projetos'), w.projetos, [
        { key: 'tipo', label: 'Tipo', placeholder: 'Marca e campanhas' }, { key: 'titulo', label: 'Cliente ou projeto', placeholder: 'CEARP' },
        { key: 'texto', label: 'O que foi feito', rows: 3, placeholder: 'Site institucional e o departamento de TI montados do zero.' }, { key: 'resultado', label: 'Resultado', placeholder: 'O que mudou para o cliente.' },
        { key: 'link', label: 'Link (opcional)', placeholder: '/blog/meu-post ou https://…' }], { collapse: { title: 'titulo', meta: 'tipo' } });
      reps.redes = repeater($('#p-redes'), s.redes, [{ key: 'nome', label: 'Nome', placeholder: 'Instagram' }, { key: 'url', label: 'Endereço', type: 'url', placeholder: 'https://' }], { cols: 'cols-2' });
      titlePreview();
      snapshot = collect();
    }
    function collect() {
      const s = state.site;
      s.inicio.titulo = val('#p-titulo').trim();
      s.inicio.texto = val('#p-texto').trim();
      s.agora.atualizado = val('#p-agora-data');
      s.paluan.texto = val('#p-paluan-texto').trim();
      s.paluan.botao = val('#p-paluan-botao').trim();
      s.email = val('#p-email').trim();
      state.about = val('#p-sobre');
      return JSON.stringify([s, state.work, state.about]);
    }
    ['#p-titulo', '#p-texto'].forEach((id) => $(id).addEventListener('input', titlePreview));
    $('#p-agora-add').addEventListener('click', () => reps.agora.add());
    $('#p-trilha-add').addEventListener('click', () => reps.trilha.add());
    $('#p-projetos-add').addEventListener('click', () => reps.projetos.add());
    $('#p-redes-add').addEventListener('click', () => reps.redes.add());
    $('#pages-save').addEventListener('click', () => busy($('#pages-save'), async () => {
      const before = JSON.parse(snapshot);
      collect();
      const s = state.site;
      // limpa linhas vazias antes de gravar
      s.agora.itens = s.agora.itens.filter((i) => i.rotulo || i.texto);
      s.redes = s.redes.filter((r) => r.nome && r.url);
      state.work.trilha = state.work.trilha.filter((t) => t.onde);
      state.work.projetos = state.work.projetos.filter((p) => p.titulo);
      if (state.legacy) { toast(LEGACY_MSG, { error: true }); return; }
      const files = [];
      if (JSON.stringify(before[0]) !== JSON.stringify(s)) files.push({ path: 'content/site.json', text: `${JSON.stringify(s, null, 2)}\n` });
      if (JSON.stringify(before[1]) !== JSON.stringify(state.work)) files.push({ path: 'content/trabalhos.json', text: `${JSON.stringify(state.work, null, 2)}\n` });
      if (before[2] !== state.about) files.push({ path: 'content/sobre.md', text: `${state.about.trim()}\n` });
      if (!files.length) { toast('Nada mudou desde o último salvamento.'); return; }
      await commitFiles(files, 'Atualiza textos das páginas');
      fill();
      toast('Páginas salvas. Vão ao ar em um ou dois minutos.');
    }).catch((err) => toast(err.message, { error: true })));
    // prévia ao vivo: a página da parte escolhida (Agora e Contato rolam até a seção)
    let sub = 'inicio';
    function showLive() {
      collect();
      const data = { site: state.site, work: state.work, about: state.about, posts: state.posts.map(live.toPost) };
      if (sub === 'inicio' || sub === 'agora') live.home(data, { scrollTo: sub === 'agora' ? 'agora' : null });
      if (sub === 'trabalhos') live.trabalhos(data);
      if (sub === 'sobre' || sub === 'contato') live.sobre(data, { scrollTo: sub === 'contato' ? 'contato' : null });
    }
    $('.subnav').addEventListener('click', (e) => { const b = e.target.closest('button[data-sub]'); if (b) { sub = b.dataset.sub; showLive(); } });
    return { fill, showLive, isDirty: () => !!snapshot && collect() !== snapshot };
  })();

  // ---------- FOTO E MARCA ----------
  const brand = (() => {
    let photo = null;   // { img, zoom }
    let icon = null;    // { files: [...], url }
    let og = null;      // { b64, url }
    const changed = () => !!(photo || icon || og || $('#b-nome').value.trim() !== (state.site.nome || ''));
    const refresh = () => {
      $('#brand-save').disabled = !changed();
      $('#b-nome-preview').textContent = $('#b-nome').value || 'Seu nome';
      $('#b-icon-tab-name').textContent = $('#b-nome').value || 'Seu nome';
      $('#b-photo').closest('.card').classList.toggle('is-changed', !!photo);
      $('#b-icon').closest('.card').classList.toggle('is-changed', !!icon);
      $('#b-og').closest('.card').classList.toggle('is-changed', !!og);
      $('#b-nome').closest('.card').classList.toggle('is-changed', $('#b-nome').value.trim() !== (state.site.nome || ''));
    };
    async function render() {
      $('#b-nome').value = state.site.nome || '';
      photo = null; icon = null; og = null;
      $('#b-photo-zoom').hidden = true;
      refresh();
      const set = async (sel, path) => { const url = await imageUrl(path).catch(() => null); if (url) $(sel).src = url; };
      set('#b-photo', state.tree.has('assets/profile.webp') ? 'assets/profile.webp' : 'assets/profile.jpg');
      set('#b-icon', 'assets/favicon.svg');
      set('#b-icon-tab', 'assets/favicon.svg');
      set('#b-og', 'assets/opengraph-image.png');
    }
    function drawPhoto() {
      const canvas = drawTo(photo.img, 224, 224, { zoom: photo.zoom });
      $('#b-photo').src = canvas.toDataURL('image/png');
    }
    $('#b-nome').addEventListener('input', refresh);
    $('#b-photo-pick').addEventListener('click', () => $('#b-photo-input').click());
    $('#b-photo-input').addEventListener('change', async (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      try {
        photo = { img: await fileToImage(file), zoom: 1 };
        $('#b-zoom').value = 1;
        $('#b-photo-zoom').hidden = false;
        drawPhoto(); refresh();
      } catch (err) { toast(err.message, { error: true }); }
    });
    $('#b-zoom').addEventListener('input', (e) => { if (photo) { photo.zoom = +e.target.value; drawPhoto(); } });

    // ícone: SVG é usado como está; PNG vira SVG com a imagem dentro. Gera PNGs e o .ico.
    async function buildIcon(file) {
      const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
      let svgText;
      if (isSvg) {
        svgText = await file.text();
        if (!/<svg[\s>]/i.test(svgText)) throw new Error('Esse SVG parece inválido.');
      }
      const img = await fileToImage(isSvg ? new File([svgText], 'icone.svg', { type: 'image/svg+xml' }) : file);
      const png = async (size) => blobToB64(await canvasBlob(drawTo(img, size, size, { fit: 'cover' }), 'image/png'));
      const [p16, p32, p128, p180, p192, p512] = await Promise.all([16, 32, 128, 180, 192, 512].map(png));
      // imagem comum: o SVG leva uma versão de 128 px (a de 512 deixava o ícone com centenas de KB)
      if (!isSvg) svgText = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><image width="128" height="128" href="data:image/png;base64,${p128}"/></svg>\n`;
      return {
        url: URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' })),
        files: [
          { path: 'assets/favicon.svg', text: svgText },
          { path: 'assets/favicon-16x16.png', b64: p16 },
          { path: 'assets/favicon-32x32.png', b64: p32 },
          { path: 'assets/apple-touch-icon.png', b64: p180 },
          { path: 'assets/android-chrome-192x192.png', b64: p192 },
          { path: 'assets/android-chrome-512x512.png', b64: p512 },
          { path: 'assets/favicon.ico', b64: icoFromPngs([[16, p16], [32, p32]]) },
        ],
      };
    }
    // .ico com PNGs dentro (aceito por todos os navegadores atuais)
    function icoFromPngs(list) {
      const pngs = list.map(([size, b64]) => [size, b64ToBytes(b64)]);
      const header = 6 + 16 * pngs.length;
      const total = header + pngs.reduce((n, [, b]) => n + b.length, 0);
      const out = new Uint8Array(total);
      const dv = new DataView(out.buffer);
      dv.setUint16(2, 1, true); dv.setUint16(4, pngs.length, true);
      let offset = header;
      pngs.forEach(([size, bytes], i) => {
        const p = 6 + i * 16;
        out[p] = size % 256; out[p + 1] = size % 256;
        dv.setUint16(p + 4, 1, true); dv.setUint16(p + 6, 32, true);
        dv.setUint32(p + 8, bytes.length, true); dv.setUint32(p + 12, offset, true);
        out.set(bytes, offset); offset += bytes.length;
      });
      return bytesToB64(out);
    }
    $('#b-icon-pick').addEventListener('click', () => $('#b-icon-input').click());
    $('#b-icon-input').addEventListener('change', async (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      try {
        icon = await buildIcon(file);
        $('#b-icon').src = icon.url; $('#b-icon-tab').src = icon.url;
        refresh();
      } catch (err) { toast(err.message, { error: true }); }
    });
    $('#b-og-pick').addEventListener('click', () => $('#b-og-input').click());
    $('#b-og-input').addEventListener('change', async (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      try {
        og = await prepared(drawTo(await fileToImage(file), 1200, 630, { background: '#ffffff' }), 'image/png');
        $('#b-og').src = og.url;
        refresh();
      } catch (err) { toast(err.message, { error: true }); }
    });

    $('#brand-save').addEventListener('click', () => busy($('#brand-save'), async () => {
      const files = [];
      const parts = [];
      if (photo) {
        const big = Math.min(1080, photo.img.naturalWidth, photo.img.naturalHeight);
        files.push({ path: 'assets/profile.webp', b64: (await prepared(drawTo(photo.img, 320, 320, { zoom: photo.zoom }), 'image/webp', 0.82)).b64 });
        // JPEG não tem transparência: foto sem fundo ganha fundo branco (sem isso, sai preto)
        files.push({ path: 'assets/profile.jpg', b64: (await prepared(drawTo(photo.img, big, big, { zoom: photo.zoom, background: '#ffffff' }), 'image/jpeg', 0.86)).b64 });
        parts.push('foto de perfil');
      }
      if (icon) { files.push(...icon.files); parts.push('ícone'); }
      if (og) { files.push({ path: 'assets/opengraph-image.png', b64: og.b64 }); parts.push('imagem de compartilhamento'); }
      const nome = $('#b-nome').value.trim();
      if (nome && nome !== (state.site.nome || '') && !state.legacy) {
        state.site.nome = nome;
        files.push({ path: 'content/site.json', text: `${JSON.stringify(state.site, null, 2)}\n` });
        parts.push('nome');
      }
      if (!files.length) return;
      await commitFiles(files, `Troca ${parts.join(', ')}`);
      $('#app-brand').textContent = state.site.nome || $('#app-brand').textContent;
      toast('Salvo. Pode levar alguns minutos para o navegador mostrar a imagem nova.');
      render();
    }).catch((err) => toast(err.message, { error: true })));

    return { render, isDirty: () => changed() };
  })();

  // ---------- PUBLICAÇÃO ----------
  async function renderTimeline() {
    const list = $('#timeline');
    list.innerHTML = '<li class="skeleton"></li><li class="skeleton"></li>';
    try {
      const [commits, runs] = await Promise.all([
        gh(`/commits?sha=${encodeURIComponent(state.branch)}&per_page=12`),
        gh(`/actions/runs?branch=${encodeURIComponent(state.branch)}&per_page=30`).catch(() => ({ workflow_runs: [] })),
      ]);
      const runBySha = new Map(runs.workflow_runs.map((r) => [r.head_sha, r]));
      list.innerHTML = commits.map((c) => {
        const msg = c.commit.message.split('\n')[0];
        const run = runBySha.get(c.sha);
        let dot = '', note = '';
        if (run) {
          if (run.status !== 'completed') { dot = 'running'; note = 'gerando'; }
          else if (run.conclusion === 'success') { dot = 'ok'; note = 'gerado'; }
          else { dot = 'fail'; note = 'falhou'; }
        }
        const label = msg.replace(COMMIT_TAG, '').trim();
        return `<li><span class="dot${dot ? ` is-${dot}` : ''}" title="${esc(note)}"></span>
          <a class="tl-msg" href="${esc(run && dot === 'fail' ? run.html_url : c.html_url)}" target="_blank" rel="noopener">${esc(label)}${note === 'falhou' ? ' · ver erro' : ''}</a>
          <span class="tl-time">${esc(timeAgo(c.commit.author.date))}</span></li>`;
      }).join('');
    } catch (err) {
      list.innerHTML = `<li><span class="dot is-fail"></span><span>${esc(err.message)}</span><span></span></li>`;
    }
  }
  $('#pub-refresh').addEventListener('click', renderTimeline);

  // ---------- entrada, saída e carga ----------
  const LEGACY_MSG = 'Esta versão ainda é o site antigo: dá para trocar posts e imagens, mas os textos das páginas e o nome só funcionam depois de juntar o visual novo.';
  async function loadAll() {
    postsSkeleton();
    await loadTree();
    const [site, work, about] = await Promise.all([readText('content/site.json'), readText('content/trabalhos.json'), readText('content/sobre.md')]);
    try {
      state.site = JSON.parse(site || '{}');
      state.work = JSON.parse(work || '{}');
    } catch { throw new Error('Os arquivos de content/ estão com erro de formatação. Corrija pelo GitHub.'); }
    state.about = about || '';
    // versão antiga do site (sem content/): textos e nome não têm onde ir
    state.legacy = !state.tree.has('content/site.json') || !state.tree.has('content/trabalhos.json');
    if (state.legacy) toast(LEGACY_MSG, { error: true });
    $('#app-brand').textContent = state.site.nome || 'Painel';
    $('#b-icon-tab-name').textContent = state.site.nome || '';
    pages.fill();
    live.reset();
    await loadPosts();
    renderPostList();
    refreshLive();
    if (currentTab === 'marca') brand.render();
    if (currentTab === 'publicacao') renderTimeline();
  }

  async function chooseBranch() {
    const branches = (await gh('/branches?per_page=100')).map((b) => b.name);
    const saved = store.get(BRANCH_KEY);
    state.branch = branches.includes(saved) ? saved : PREFERRED_BRANCHES.find((b) => branches.includes(b)) || branches[0];
    const select = $('#branch');
    select.innerHTML = branches.map((b) => `<option value="${esc(b)}"${b === state.branch ? ' selected' : ''}>${esc(b === 'main' ? 'main (site no ar)' : b === 'dev' ? 'dev (em construção)' : b)}</option>`).join('');
    updateSiteLink();
  }
  function updateSiteLink() { $('#view-site').href = SITE_URLS[state.branch] || SITE_URLS.main; }
  $('#branch').addEventListener('change', async (e) => {
    const next = e.target.value;
    if ((editor.isDirty() || pages.isDirty() || brand.isDirty()) && !(await confirmDialog('Trocar de versão?', 'Há mudanças não salvas nesta versão. Elas vão se perder.', 'Trocar'))) { e.target.value = state.branch; return; }
    state.branch = next;
    store.set(BRANCH_KEY, next);
    updateSiteLink();
    state.blobCache.clear();
    await goTab(currentTab === 'editor' ? 'posts' : currentTab, { force: true });
    loadAll().catch((err) => toast(err.message, { error: true }));
  });

  async function start() {
    $('#login').hidden = true;
    $('#app').hidden = false;
    try {
      await chooseBranch();
      const tab = location.hash.slice(1);
      await goTab(['posts', 'paginas', 'marca', 'publicacao'].includes(tab) ? tab : 'posts', { force: true });
      await loadAll();
    } catch (err) { if (err.status !== 401) toast(err.message, { error: true, ms: 8000 }); }
  }

  function logout(message) {
    store.remove(TOKEN_KEY);
    state.token = null;
    $('#app').hidden = true;
    $('#login').hidden = false;
    $('#login-token').value = '';
    const errEl = $('#login-error');
    errEl.hidden = !message;
    errEl.textContent = message || '';
  }
  $('#logout').addEventListener('click', async () => {
    if ((editor.isDirty() || pages.isDirty() || brand.isDirty()) && !(await confirmDialog('Sair sem salvar?', 'As mudanças não salvas vão se perder.', 'Sair'))) return;
    logout();
  });

  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const token = $('#login-token').value.trim();
    const errEl = $('#login-error');
    errEl.hidden = true;
    if (!token) return;
    state.token = token;
    await busy($('#login-submit'), async () => {
      try {
        await gh('');
        store.set(TOKEN_KEY, token, $('#login-remember').checked);
        start();
      } catch (err) {
        state.token = null;
        errEl.textContent = err.status === 401 ? 'Essa chave não funcionou. Confira se copiou inteira.' : err.message;
        errEl.hidden = false;
        $('#login').hidden = false;
        $('#app').hidden = true;
      }
    });
  });

  $$('.tab').forEach((t) => t.addEventListener('click', () => goTab(t.dataset.tab)));
  window.addEventListener('beforeunload', (e) => {
    if (state.token && (editor.isDirty() || pages.isDirty() || brand.isDirty())) { e.preventDefault(); e.returnValue = ''; }
  });

  // início
  $('#help-repo').textContent = REPO;
  state.token = store.get(TOKEN_KEY);
  if (state.token) start(); else logout();
})();
