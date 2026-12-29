import { Game } from './core/Game.js';
import { UI } from './ui/UI.js';

async function boot() {
  let ui = null;
  try {
    ui = new UI();
    ui.setLoading(0.02, 'Waking the paddock');
    await document.fonts.ready;
    const game = new Game(ui);
    await game.initialize();
  } catch (error) {
    console.error('[APEX CRASH] Boot failed:', error);
    if (ui) {
      ui.setLoading(1, 'Stalled');
      ui.showFatal(
        error && error.message
          ? `Start Park could not be built: ${error.message}`
          : 'APEX CRASH needs WebGL 2. Try the latest Chrome, Edge or Firefox with hardware acceleration enabled.'
      );
    }
  }
}

boot();
