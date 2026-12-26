import { useEffect } from 'react';
import type { AimKey, Game } from '../game/game';

const AIM: Record<string, AimKey> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};

const typing = (t: EventTarget | null): boolean =>
  t instanceof HTMLInputElement || t instanceof HTMLSelectElement;

/** Keyboard input. Pointer input belongs to the camera rig. */
export function useControls(game: Game): void {
  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      if (e.code === 'Escape') {
        e.preventDefault();
        if (!e.repeat) game.toggleMenu();
        return;
      }
      if (typing(e.target)) return;
      const phase = game.match?.phase;
      // Menus and the winner overlay keep normal keyboard behaviour for their buttons.
      if (game.menuOpen || phase === 'over' || !phase || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) game.pressFire();
      } else if (e.code === 'Enter' && phase === 'flyover') {
        game.skipFlyover();
      } else if (AIM[e.code]) {
        e.preventDefault();
        game.setAimKey(AIM[e.code], true);
      }
    };
    const up = (e: KeyboardEvent): void => {
      if (e.code === 'Space') {
        const phase = game.match?.phase;
        if (phase && phase !== 'over' && !game.menuOpen && !typing(e.target)) e.preventDefault();
        game.releaseFire();
      } else if (AIM[e.code]) game.setAimKey(AIM[e.code], false);
    };
    const drop = (): void => game.cancelInput();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', drop);
    document.addEventListener('visibilitychange', drop);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', drop);
      document.removeEventListener('visibilitychange', drop);
    };
  }, [game]);
}
