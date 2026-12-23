import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

function verifyStylesheets() {
  const ready = getComputedStyle(document.documentElement).getPropertyValue('--daw-bg-deep').trim();
  if (ready) return;
  const links = document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href*="/assets/"]');
  links.forEach((link) => {
    if (link.dataset.recovered) return;
    link.dataset.recovered = '1';
    const fresh = link.cloneNode() as HTMLLinkElement;
    const base = link.getAttribute('href')?.split('?')[0] ?? '';
    if (!base) return;
    fresh.removeAttribute('crossorigin');
    fresh.href = `${base}?v=${Date.now()}`;
    link.after(fresh);
  });
}

if (document.readyState === 'complete') {
  verifyStylesheets();
} else {
  window.addEventListener('load', verifyStylesheets, { once: true });
}

window.addEventListener('vite:preloadError', () => {
  if (!sessionStorage.getItem('jd-preload-retry')) {
    sessionStorage.setItem('jd-preload-retry', '1');
    window.location.reload();
  }
});

const root = createRoot(document.getElementById('root')!);
function start() {
  root.render(<App />);
}
if (location.pathname === '/hub') {
  location.replace('/hub/'+location.search+location.hash);
} else if (location.hash.startsWith('#handoff=')) {
  const code = location.hash.slice('#handoff='.length);
  const openHub = new URLSearchParams(location.search).get('hub') === '1';
  history.replaceState(history.state, '', location.pathname + location.search);
  root.render(<p role="status" className="p-6 text-white">Aanmelden bij Studio 285…</p>);
  // Do not mount any cloud observers for the previous account during an exchange.
  void import('./firebase/studioCloud').then(cloud => cloud.acceptHandoff(code)).then(() => { if (openHub) location.replace('/hub/'); else start(); }).catch(() => {
    root.render(<main role="alert" className="p-6 text-white">
      <p>De aanmelding is verlopen of kon niet worden bevestigd.</p>
      <a className="underline" href="https://studio285.jamaldrenthe.com/inloggen.html">Opnieuw inloggen</a>
      <p><a className="underline" href="/">Terug naar de studio</a></p>
    </main>);
  });
} else start();
