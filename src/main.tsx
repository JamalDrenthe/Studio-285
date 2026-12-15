import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const root = createRoot(document.getElementById('root')!);
function start() {
  root.render(<App />);
}
if (location.hash.startsWith('#handoff=')) {
  const code = location.hash.slice('#handoff='.length);
  history.replaceState(history.state, '', location.pathname + location.search);
  root.render(<p role="status" className="p-6 text-white">Aanmelden bij Studio 285…</p>);
  // Do not mount any cloud observers for the previous account during an exchange.
  void import('./firebase/studioCloud').then(cloud => cloud.acceptHandoff(code)).then(start).catch(() => {
    root.render(<main role="alert" className="p-6 text-white">
      <p>De aanmelding is verlopen of kon niet worden bevestigd.</p>
      <a className="underline" href="https://studio285.jamaldrenthe.com/inloggen.html">Opnieuw inloggen</a>
      <p><a className="underline" href="/">Terug naar de studio</a></p>
    </main>);
  });
} else start();
