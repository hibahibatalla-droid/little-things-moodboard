# little things

A playful, responsive space for collecting photos, comments, notes, and memories together.

## Use the app

Open the public site over HTTPS or open `index.html` in a modern browser. Create a monthly album or a named custom album, choose multiple photos (up to 5 MB each), add comments to photos, and rearrange cards with the touch-friendly handle or arrow keys. Custom albums can be shared or private. Display names are saved on each device and appear on contributions; they are labels, not authenticated accounts.

The shared board uses Firebase Realtime Database. Anyone with its invite link can view and edit shared albums, so only share links with people you trust. A private album stays in this browser on this device and is not uploaded or visible to invite-link holders. Private albums are not protected by a login, do not sync to your other devices, and may be removed if you clear this site's browser data. To share one, open it and choose **Share album**; it will be moved to the shared board, where anyone with the invite link can view and edit it. Changes sync when connected; the service worker caches the app shell for quicker loading, but collaborative updates still need an internet connection.

## Add it to a phone

- **iPhone:** Open the site in Safari, tap **Share**, then **Add to Home Screen**.
- **Android:** Open it in Chrome, tap **⋮**, then **Install app** or **Add to Home screen**.

## Storage

Shared photos are stored in the shared Realtime Database as image data, not in a separate photo-storage bucket. Private albums are stored locally in the browser's IndexedDB. The app allows up to 5 MB per selected photo and 200 photos or notes per album, but image data takes more space when encoded. Firebase's current no-cost Realtime Database tier includes 1 GB stored and 10 GB downloaded per month; usage above included quotas is metered on Blaze. A single database read is also limited to 256 MB. Because this app reads the whole shared board at once, around 35 full-size photos could approach that read limit even before the 1 GB storage quota. Actual capacity depends on photo sizes and other board content. Large uploads may exceed a browser's local offline-cache capacity, so keep the app open and online until they finish syncing. There is no unlimited storage tier. See [Firebase pricing](https://firebase.google.com/pricing) and [Realtime Database limits](https://firebase.google.com/docs/database/usage/limits), and check the rate for the database's region before enabling billing.

For a much larger photo library, move image files to Cloud Storage and keep only their URLs in the database. Cloud Storage is also metered and requires a billing-enabled Firebase project; don't enable it without reviewing the project's costs and access rules.
