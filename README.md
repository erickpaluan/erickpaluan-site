# Erick Paluan — site pessoal

Site estático em HTML, CSS e JavaScript nativos. O **blog é gerado a partir de arquivos Markdown** por um script pequeno (`build.js`). O mesmo script mantém cabeçalho, rodapé e `<head>` iguais em todas as páginas e gera a página 404, o `sitemap.xml` e o `feed.xml`.

## Painel (/admin)

O jeito mais fácil de mexer no site: abra **/admin** (`erickpaluan.com.br/admin`) no computador ou no celular. Atalhos: código Konami (↑ ↑ ↓ ↓ ← → ← → B A) no computador, ou botão direito / tocar e segurar no nome do topo.

- **Blog**: escreva notas curtas e textos, com prévia, imagens (cole, arraste ou escolha), capa, tags e rascunho.
- **Páginas**: textos do início (com o trecho de marca-texto), "Agora", chamada da Paluan, sobre, "Por onde passei", trabalhos, e-mail e redes.
- **Marca**: nome no topo, ícone da aba (gera todos os tamanhos e o `.ico`) e imagem de compartilhamento.
- **Publicação**: o que mudou e se já foi gerado.

O painel não tem servidor: ele grava direto no GitHub, com uma **chave de acesso** que vale só para este repositório. Para criar a chave (uma vez):

1. GitHub → Settings → Developer settings → [Fine-grained tokens](https://github.com/settings/personal-access-tokens/new).
2. *Repository access*: **Only select repositories** → `erickpaluan-site`.
3. *Permissions*: **Contents: Read and write** e **Actions: Read-only**.
4. Cole a chave na tela de entrada do painel. Ela fica só naquele navegador. Se perder o aparelho, revogue a chave no GitHub.

A versão editada vem do endereço: `erickpaluan.com.br/admin` edita o site no ar (`main`); `dev.erickpaluan.com.br/admin` e as prévias da Vercel editam a `dev`.

Cada "Salvar" vira um commit com `[painel]` no começo. O GitHub Actions (`.github/workflows/gerar-site.yml`) roda o `build.js` e grava as páginas geradas; a Vercel publica esse commit. Leva um ou dois minutos.

## Começar (uma vez)

```
npm install
```

Precisa de Node 18 ou mais novo.

## Ver o site no seu computador

```
npm run dev
```

Abre um servidor em http://localhost:3000 que **imita a Vercel**: endereços sem `.html`, página 404 e arquivos privados bloqueados. Mostra os rascunhos (só ali), regenera o blog e recarrega a página sozinho quando você salva um `.md`, o CSS, o JS ou o `build.js`.

> Abrir o `index.html` com dois cliques **não funciona mais**: os links são absolutos (`/blog`, `/projects`) para funcionarem com endereços limpos. Use `npm run dev`.

## Escrever uma nota

Notas são posts curtos do dia a dia, sem título. Copie `posts/_modelo-nota.md`, mantenha `tipo: nota` e escreva o texto. Na lista do blog a nota aparece inteira (ou um trecho), agrupada por mês, e o filtro Notas / Textos aparece quando há os dois tipos.

## Escrever um artigo

1. Copie `posts/_modelo.md` para `posts/nome-do-artigo.md` (o nome vira o endereço: `/blog/nome-do-artigo`).
2. Preencha o cabeçalho (`title`, `date` no formato AAAA-MM-DD, `description` e `tags`) e escreva em Markdown. As tags vão numa linha só, separadas por vírgula: `tags: ideias, estudos`.
3. Confira com `npm run dev`. Quando estiver bom, tire a linha `draft: true`.
4. Rode `npm run blog` para gerar os arquivos finais e faça commit **do `.md` e dos arquivos gerados** (`blog/`, `assets/blog/`, `404.html`, `sitemap.xml`, `feed.xml`, `index.html`). A Vercel publica sozinha.

Rascunhos: `draft: true` esconde o artigo do site publicado. Arquivos que começam com `_` são ignorados.

Imagem do artigo: coloque o arquivo em `posts/images/` e use `image: nome.jpg` no cabeçalho. O gerador cria a miniatura da lista, a capa e a imagem de compartilhamento em `assets/blog/` (pasta gerada: não edite, mas envie ao GitHub). `bg-post: false` desliga só a capa grande. Sem `image`, a lista mostra um ícone de documento.

Imagens dentro do texto: coloque o arquivo em `posts/images/` (qualquer tamanho) e escreva só o nome no Markdown:

```
![Descrição para leitores de tela](tela-do-sistema.png "Legenda opcional")
```

O gerador reduz para no máximo 1200 px de largura, converte para WebP e define largura e altura. Uma imagem sozinha numa linha vira figura com legenda. Endereços externos (`https://...`) são aceitos e não são alterados.

## Estrutura

- `index.html`, `sobre.html`, `trabalhos.html`: moldes das páginas principais. Os trechos entre `<!-- site:... -->` são gerados, não edite esses
- `content/site.json`, `content/sobre.md`, `content/trabalhos.json`: **os textos das páginas** (o painel edita estes arquivos)
- `admin/`: o painel (`index.html`, `admin.css`, `admin.js` e o `marked` em `admin/vendor/`)
- `.github/workflows/gerar-site.yml`: gera as páginas quando um post ou texto muda
- `posts/*.md`: **artigos do blog (é aqui que você escreve)**
- `posts/images/`: imagens dos artigos (originais, qualquer tamanho)
- `build.js`: gerador. **Para mudar o menu, o rodapé ou os links de redes sociais, edite aqui** e rode `npm run blog`
- `scripts/dev.js`: servidor local do `npm run dev`
- `blog/`, `assets/blog/`, `404.html`, `sitemap.xml`, `feed.xml`: **gerados**, não edite à mão
- `css/style.css`, `js/main.js`: estilos e comportamento (tema, filtro de tags, progresso de leitura, sugestões do 404)
- `assets/`: imagens, ícones e as fontes Inter e Bricolage Grotesque (`assets/fonts/`, licenças OFL incluídas)
- `vercel.json`: endereços sem `.html`, redirecionamentos e cache da fonte

## Trabalhos

A página `/trabalhos` (antiga `/projects`, que agora redireciona) é gerada de `content/trabalhos.json`: cada trabalho tem tipo, nome, o que foi feito, resultado e um link opcional. Pelo painel: aba **Páginas**.

## Página 404

Gerada pelo `build.js` (`404.html`) e usada pela Vercel em qualquer endereço que não existe, em qualquer profundidade. Ela mostra o endereço procurado e sugere "Você quis dizer…?" com a página mais parecida (ou a lista da seção, no caso de `/blog/qualquer-coisa`). O "0" do 404 gira ao passar o mouse e, ao clicar, troca o tema. As sugestões usam a lista de páginas e artigos publicados, atualizada a cada build.

## Publicar

Na Vercel, **não configure comando de build nem diretório de saída**: o HTML já vai pronto no repositório.

O `vercel.json` tem um `ignoreCommand` que pula o deploy dos commits `[painel]` que mexem em `posts/` ou `content/`, porque logo em seguida o GitHub Actions grava as páginas geradas e esse é o commit que vale publicar. Commits do painel que só trocam imagens (ícone, imagem de compartilhamento) são publicados direto.

Em `dev.erickpaluan.com.br` todas as páginas saem com `X-Robots-Tag: noindex`, para o Google não indexar a versão em construção. O `/admin` também nunca é indexado.

O `.vercelignore` precisa deixar o `package.json` no deploy, porque a instalação da Vercel depende dele. Para os arquivos de trabalho não ficarem abertos, o `vercel.json` redireciona `/posts/...` (onde ficam os rascunhos), `/content/...`, `/scripts/...` e `/build.js` para o blog ou para o início. Depois do deploy, confira que `/posts/_modelo.md` cai no blog.

## Domínio

O endereço do site está em `SITE` no topo do `build.js` e é usado no sitemap, no RSS e nas tags canônicas.
