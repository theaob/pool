// Online multiplayer server (see server/server.mjs and the README).
// Used by the Android app. In a browser, the game always talks to the server
// it was loaded from (node server/server.mjs). Players can also override it in OPTIONS.
export const ONLINE_SERVER = 'wss://pool.onurbaykal.com/ws';
// The server's access key. Left empty here (this repository is public); the
// Android build fills it in from android/online.properties or the
// PIXELPOOL_ACCESS_KEY environment variable. A key entered in OPTIONS wins.
export const ONLINE_KEY = '';
