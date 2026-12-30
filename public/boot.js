document.querySelector('.skip').onclick = event => {
  event.preventDefault();
  document.getElementById('title').focus();
};
import('/app.js').catch(error => {
  console.error('Falha ao iniciar o painel.',error);
  const content = document.getElementById('content');
  content.setAttribute('aria-busy','false');
  content.innerHTML = '<div class="panel empty" role="alert">Não foi possível iniciar o painel. <button class="link">Recarregar página</button></div>';
  content.querySelector('button').onclick = () => location.reload();
});
