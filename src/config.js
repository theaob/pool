// Online multiplayer server (see server/server.mjs and the README).
// Empty: use the server the page was loaded from (node server/server.mjs).
// The Android app has no such origin, so set a full URL to play online there,
// e.g. 'wss://pool.example.com/ws'. Players can also override it in OPTIONS.
export const ONLINE_SERVER = '';
