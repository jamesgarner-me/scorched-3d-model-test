import { Canvas, useFrame } from '@react-three/fiber';
import { lazy, Suspense, useSyncExternalStore } from 'react';
import { PCFShadowMap } from 'three';
import type { Game } from '../game/Game';
import { MatchScene } from '../scene/MatchScene';
import { Hud } from './Hud';
import { Loading, Menu, Over, Paused } from './Screens';

// Tree-shaken out of production builds.
const DebugPanel = import.meta.env.DEV ? lazy(() => import('./DebugPanel')) : null;

function Clock({ game }: { game: Game }) {
  useFrame((_, dt) => game.tick(dt), -2);
  return null;
}

export function App({ game }: { game: Game }) {
  useSyncExternalStore(game.subscribe, game.getVersion);
  const { match, screen } = game;
  return (
    <>
      <Canvas
        className="stage"
        shadows={{ type: PCFShadowMap }}
        dpr={[1, 1.5]}
        camera={{ fov: 50, near: 0.4, far: 3000 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
      >
        <color attach="background" args={['#04060a']} />
        <Clock game={game} />
        {match && <MatchScene key={game.matchId} game={game} match={match} />}
      </Canvas>
      {screen === 'match' && match && <Hud key={game.matchId} game={game} match={match} />}
      {screen === 'menu' && <Menu game={game} />}
      {screen === 'loading' && <Loading game={game} />}
      {screen === 'match' && game.paused && <Paused game={game} />}
      {screen === 'match' && match?.phase === 'over' && <Over game={game} match={match} />}
      {DebugPanel && <Suspense fallback={null}><DebugPanel game={game} /></Suspense>}
    </>
  );
}
