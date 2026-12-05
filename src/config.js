// Online multiplayer server (see server/server.mjs and the README).
// Used by the Android app. In a browser, the game always talks to the server
// it was loaded from (node server/server.mjs). Players can also override it in OPTIONS.
export const ONLINE_SERVER = 'wss://pool.onurbaykal.com/ws';
