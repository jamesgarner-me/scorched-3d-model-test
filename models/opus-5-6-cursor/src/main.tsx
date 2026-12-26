import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Game } from './game/game';
import { modeFromSearch } from './game/mode';
import './styles.css';

const game = new Game();
game.newMatch({ mode: modeFromSearch(window.location.search) });

if (import.meta.env.DEV) {
  Object.assign(window, { game });
  let logged = '';
  game.subscribe(() => {
    const { seed, preset } = game.getUi();
    if (seed === logged) return;
    logged = seed;
    console.info(`[planet] preset=${preset} seed=${seed}`);
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App game={game} />
  </StrictMode>,
);
