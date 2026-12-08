// Roda no <head>, antes de a página aparecer (por isso sem defer; é bem pequeno e fica em cache):
// - aplica o tema salvo já no primeiro quadro, sem piscar o claro antes do escuro;
// - marca que há JS, para o cabeçalho já nascer no formato certo (sem o menu aparecer e sumir);
// - da segunda página em diante, a troca entre páginas é um esmaecer suave em vez da animação de entrada.
(() => {
  const root = document.documentElement;
  root.classList.add('js');
  try {
    const theme = localStorage.getItem('theme');
    if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  } catch (e) { /* sem armazenamento: fica no tema claro */ }
  try {
    // com troca de página animada pelo navegador (Chrome, Edge, Safari), a entrada fica por conta dela;
    // sem ela (ex.: Firefox), o conteúdo entra com uma subida curta, no mesmo tempo
    if (sessionStorage.getItem('visitou')) root.classList.add('onpagereveal' in window ? 'is-returning' : 'is-returning-simples');
    else sessionStorage.setItem('visitou', '1');
  } catch (e) { /* ignora */ }
})();
