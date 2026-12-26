import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Game } from './game/Game';
import { attachInput } from './game/input';
import { App } from './ui/App';
import './ui/style.css';

// Read once at load: only ?mode=demo selects the computer-versus-computer demo.
const demo = new URLSearchParams(window.location.search).get('mode') === 'demo';
const game = new Game(demo);
attachInput(game);
if (demo) void game.newMatch();
if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App game={game} />
  </StrictMode>,
);
