const screens = [...document.querySelectorAll('.screen')];
const showScreen = id => {
  screens.forEach(s => s.classList.toggle('active-screen', s.id === id));
  history.replaceState(null, '', location.pathname);
  window.scrollTo({top: 0, behavior: 'smooth'});
};
document.querySelectorAll('[data-screen]').forEach(el => el.addEventListener('click', e => { e.preventDefault(); showScreen(el.dataset.screen); }));
document.querySelectorAll('[data-open]').forEach(el => el.addEventListener('click', () => document.getElementById(el.dataset.open).showModal()));
document.querySelectorAll('[data-close]').forEach(el => el.addEventListener('click', () => el.closest('dialog').close()));
document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); }));
document.querySelectorAll('.nav-link').forEach(el => el.addEventListener('click', event => { event.preventDefault(); document.querySelectorAll('.nav-link').forEach(n => n.classList.remove('active')); el.classList.add('active'); showScreen(el.getAttribute('href').slice(1)); }));
if (location.hash && document.querySelector(location.hash)?.classList.contains('screen')) showScreen(location.hash.slice(1));
