const root = document.documentElement;
const saved = localStorage.getItem('concierge-appearance');
root.dataset.theme = saved === 'light' || saved === 'dark'
  ? saved : matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
const button = document.getElementById('appearance');
function label() { button.textContent = root.dataset.theme === 'dark' ? 'Light mode' : 'Dark mode'; }
label();
button.addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('concierge-appearance', root.dataset.theme);
  label();
});
