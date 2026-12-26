import { useSyncExternalStore } from 'react';
import type { Game, UiState } from '../game/game';

export const useGameUi = (game: Game): UiState => useSyncExternalStore(game.subscribe, game.getUi);
