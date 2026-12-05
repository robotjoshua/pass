/** What a Player file names itself, so a file of another kind is refused by name. */
export const PLAYER_FORMAT = 'pass-player';

/**
 * The version of the Player file that PASS writes and this package reads.
 * A file of a later version may need a runtime this package does not have,
 * so it is refused rather than played wrongly.
 */
export const PLAYER_VERSION = 1;

/** How a Player file's name ends. */
export const PLAYER_FILE_SUFFIX = '.pass-player.json';
