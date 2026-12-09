// Tela de abertura com a logo animada: some sozinha ou com um toque.
const tela = document.getElementById('abertura');
if (tela) {
  const reduzido = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let fechada = false;
  const fechar = () => {
    if (fechada) return;
    fechada = true;
    tela.classList.add('some');
    setTimeout(() => tela.remove(), 450);
  };
  tela.addEventListener('click', fechar);
  setTimeout(fechar, reduzido ? 1200 : 4300);
}
