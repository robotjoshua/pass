/** What a Player file names itself, so a file of another kind is refused by name. */
export const PLAYER_FORMAT = 'pass-player';

/**
 * The latest version of the Player file that PASS writes and this package
 * reads. A file of a later version may need a runtime this package does not
 * have, so it is refused rather than played wrongly. Version 2 added
 * simulations, kept frames and `uSound`; PASS still writes version 1 for a
 * stack that uses none of them, so an older player plays it.
 */
export const PLAYER_VERSION = 2;

/** How a Player file's name ends. */
export const PLAYER_FILE_SUFFIX = '.pass-player.json';
