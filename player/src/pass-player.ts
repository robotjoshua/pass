/**
 * The PASS Player: plays a stack exported from PASS as a Player file, with
 * plain WebGL2 and no dependencies. Importing it defines `<pass-player>`.
 */
import { PassPlayerElement } from './pass-player-element';

export { createPlayer } from './create-player';
export { PassPlayerElement } from './pass-player-element';
export { fetchPlayerFile, readPlayerFile } from './player-file';
export { PLAYER_FILE_SUFFIX, PLAYER_FORMAT, PLAYER_VERSION } from './player-format';
export type {
  ControlType,
  ControlValue,
  InputName,
  PassPlayer,
  PictureElement,
  PlayerControl,
  PlayerFile,
  PlayerStack,
  SoundSource,
} from './types';

declare global {
  interface HTMLElementTagNameMap {
    'pass-player': PassPlayerElement;
  }
}

if (!customElements.get('pass-player')) {
  customElements.define('pass-player', PassPlayerElement);
}
