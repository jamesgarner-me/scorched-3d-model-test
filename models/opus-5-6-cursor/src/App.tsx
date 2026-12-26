import { Suspense, lazy, useEffect } from 'react';
import { GameAudio } from './game/audio';
import type { Game } from './game/game';
import { Scene } from './render/Scene';
import { Hud } from './ui/Hud';
import { Loading, Menu, Winner } from './ui/Overlays';
import { useControls } from './ui/useControls';
import { useGameUi } from './ui/useGameUi';

// Dropped from production bundles entirely.
const DebugPanel = import.meta.env.DEV ? lazy(() => import('./ui/DebugPanel')) : null;

export function App({ game }: { game: Game }) {
  const ui = useGameUi(game);
  useControls(game);
  useEffect(() => new GameAudio(game).connect(), [game]);

  return (
    <main>
      <Scene game={game} />
      {!ui.loading && <Hud game={game} ui={ui} />}
      {ui.phase === 'over' && !ui.loading && <Winner key={ui.matchId} game={game} ui={ui} />}
      {ui.menuOpen && <Menu game={game} ui={ui} />}
      <Loading ui={ui} />
      {DebugPanel && (
        <Suspense fallback={null}>
          <DebugPanel game={game} ui={ui} />
        </Suspense>
      )}
    </main>
  );
}
