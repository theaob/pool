# Play Console answers and launch steps

Answers for Play Console > Policy and programs > App content, based on what the app and `server/server.mjs` actually do (checked 9 December 2026). If the app changes (ads, analytics, chat, purchases), revisit these.

## What the app does with data (the facts behind the answers)

- No accounts, ads, analytics, crash reporting, in-app purchases or third-party SDKs. Permissions: `INTERNET`, `VIBRATE`.
- Progress and settings stay on the phone (WebView localStorage). `allowBackup="true"`, so Android's own backup may include them.
- The app makes a random 32-hex-digit player ID on first run. It is not derived from the device or a Google account.
- Online play (`wss://pool.onurbaykal.com/ws`, encrypted):
  - Code and invite-link games: the server only relays moves between the two phones; nothing is saved.
  - QUICK MATCH: the app sends the player ID and its medium/hard CPU win counts. The server stores `sha256('pixelpool:' + id)` truncated, with an Elo rating, number of rated games and last-game time (`RATINGS_FILE`). Match results (who won) update that rating.
  - IP addresses live only in memory (per-IP connection limit and wrong-code limit), are not logged or written to disk. Cloudflare sits in front if the tunnel setup is used.
  - Display names are always `PLAYER`; no chat or free text.

## Data safety

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | **Yes** |
| Is all of the user data collected by your app encrypted in transit? | **Yes** (wss://) |
| Which of the following methods of account creation does your app support? | **My app does not allow users to create an account** |
| Data deletion URL | Not required without accounts; leave blank or give `https://theaob.github.io/pool/privacy.html` |

Data types to tick, each **Collected: yes, Shared: no, Processed ephemerally: no, Required or optional: Optional (users can choose, it only happens if they use QUICK MATCH)**, **Purpose: App functionality**:

- **Device or other IDs**: the random player ID (stored as a hash).
- **App activity > Other actions**: game results and CPU win counts used for the hidden matchmaking rating.

Not collected: location, personal info, financial info, health, messages, photos, audio, files, calendar, contacts, web history, app info and performance. IP addresses are used only for rate limiting in memory, which counts as ephemeral processing, so they don't need to be declared.

## Content rating (IARC questionnaire)

- Email: Onur's. Category: **Game** (not "All other app types").
- Violence, fear, sexuality, nudity, language, controlled substances, crude humour: **No** to all.
- Gambling: **No**. There is no simulated gambling and no betting; coins are earned in play and can't be bought or cashed out.
- Does the app natively allow users to interact or exchange content (voice, text, images, audio)? **No**. Online players only see each other's moves, and names are fixed to `PLAYER`.
- Does the app share the user's current physical location with other users? **No**.
- Does the app allow users to purchase digital goods? **No**.
- Does the app contain a web browser or search engine giving unrestricted internet access? **No** (the WebView only shows the bundled game).

Expected result: PEGI 3, ESRB Everyone, USK 0, IARC 3+.

## Other App content declarations

| Section | Answer |
|---|---|
| Privacy policy | `https://theaob.github.io/pool/privacy.html` |
| Ads | **No, my app does not contain ads** |
| App access | **All functionality is available without any special access** |
| Target audience and content | Ages **13-15, 16-17, 18+** (recommended). Ticking any under-13 group pulls the app into the Families policy, with extra rules and review. "Could your store listing unintentionally appeal to children?": No |
| News app | No |
| COVID-19 contact tracing / status | No |
| Government app | No |
| Financial features | My app doesn't provide any financial features |
| Health | No health features |
| Data safety | See above |

## What only Onur can do

1. **Developer account.** Create a Play Console account (one-time US$25 fee, ID verification) at https://play.google.com/console/signup. A *personal* account created after 13 November 2023 must run a **closed test with at least 12 testers opted in for 14 days in a row** before it can apply for production access; an *organization* account (needs a D-U-N-S number) skips this.
2. **Create the app**: name "The AoB's Pixel Pool", default language English (US), Game, Free. Free can't later be changed to paid.
3. **Play App Signing**: on first upload, keep "Use Google-generated key" and the CI keystore becomes the *upload key*. Save the keystore and passwords somewhere safe outside GitHub too.
4. **Turn on GitHub Pages**: repo Settings > Pages > Build and deployment > Source "Deploy from a branch", branch `main`, folder `/docs`, Save. After a minute `https://theaob.github.io/pool/privacy.html` is live; check it in a browser before entering it in Play Console.
5. **App Links**: after the first upload, copy the SHA-256 from Play Console > Test and release > App integrity > App signing, set it as `ANDROID_CERT_SHA256` on the server (comma-separate it with your upload key's fingerprint if you also sideload), and redeploy. Invite links then open the app directly.
6. **Fill App content** with the answers above, and the **Main store listing** from `store/listing.md` and the images in `store/`.
7. **Upload the AAB**: download the `pixel-pool-<version>-aab` artifact from the latest green "Android APK" run on `main`, then Test and release > Testing > Closed testing > Create track/release, upload, add testers (an email list or Google Group), roll out. Every CI run has a new versionCode, so any later build can be uploaded.
8. **Closed test for 14 days** with 12+ testers (personal accounts), then Dashboard > **Apply for production**, answer the questions about the test, and wait for approval (Google says up to 7 days).
9. **Production release**: promote the tested release (or upload a newer AAB), pick countries, send for review.
10. Optional: `PIXELPOOL_ACCESS_KEY` repo secret if the server uses `ACCESS_KEY`. Without it the Play build can't play online against a server that requires a key.
