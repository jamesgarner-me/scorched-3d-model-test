import type { Game } from './Game';
import type { AimInput } from '../sim/match';

const AIM_KEYS: Record<string, keyof AimInput> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
};

const isField = (t: EventTarget | null) => t instanceof HTMLInputElement && t.type !== 'radio';

export function attachInput(game: Game): () => void {
  /** True while the match itself, rather than a dialog, should get the keys. */
  const live = () => game.screen === 'match' && !game.paused && !!game.match && game.match.phase !== 'over';

  const down = (e: KeyboardEvent) => {
    game.sfx.unlock();
    if (isField(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
      game.setPaused(!game.paused);
      return;
    }
    if (e.code === 'KeyM' && !e.repeat) {
      game.toggleMute();
      return;
    }
    if (!live()) return;
    const m = game.match!;
    const aim = AIM_KEYS[e.code];
    if (aim) {
      e.preventDefault();
      if (!game.demo) m.input[aim] = true;
    } else if (e.code === 'Space') {
      // Also stops a focused button from being pressed by the fire key.
      e.preventDefault();
      if (!e.repeat && !game.demo && m.startCharge()) game.notify();
    }
  };

  const up = (e: KeyboardEvent) => {
    const m = game.match;
    if (!m) return;
    const aim = AIM_KEYS[e.code];
    if (aim) m.input[aim] = false;
    if (e.code === 'Space' && live()) {
      e.preventDefault();
      if (!game.demo) m.releaseCharge();
    }
  };

  const blur = () => game.releaseInputs();
  const unlock = () => game.sfx.unlock();
  // Frames stop in a hidden tab, so nothing else would silence the whistle.
  const hidden = () => { if (document.hidden) game.sfx.stopFlight(); };
  document.addEventListener('visibilitychange', hidden);
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  window.addEventListener('pointerdown', unlock);
  return () => {
    document.removeEventListener('visibilitychange', hidden);
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
    window.removeEventListener('pointerdown', unlock);
  };
}
