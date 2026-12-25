// Online multiplayer server (see server/server.mjs and the README). The apps
// always use this address; players can't change it.
export const ONLINE_SERVER = 'wss://pool.onurbaykal.com/ws';
// The server's access key. Left empty here (this repository is public); the
// Android build fills it in from android/online.properties or the
// PIXELPOOL_ACCESS_KEY environment variable.
export const ONLINE_KEY = '';

// Shown on the title screen. APP_VERSION is also the Android versionName;
// keep it equal to "version" in package.json. The Android build fills in
// APP_BUILD with its versionCode, so it stays empty in the web version.
export const APP_VERSION = '0.1.0';
export const APP_BUILD = '';
export const versionLabel = (version = APP_VERSION, build = APP_BUILD) => `V${version}${build && ` (${build})`}`;
