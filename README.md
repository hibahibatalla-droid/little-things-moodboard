# little things

A playful, responsive space for collecting photos, comments, notes, and memories together.

## Use the app

Open the public site over HTTPS or open `index.html` in a modern browser. Create a monthly album or a named custom album, choose multiple photos (up to 5 MB each), add comments to photos, and rearrange cards with the touch-friendly handle or arrow keys. Custom albums can be shared or private. The display name shown on contributions is still a friendly label; use the **Sign in** button to create an email/password account and a unique username for selective sharing.

Use **My boards** to create separate boards or switch between board links opened in this browser. Each board has its own invite link and content. The board list is stored only in this browser; opening a board invite on another device adds that board there. Boards use the existing invite-link access model, not account-private access: anyone with a board's invite link can view and edit its shared content, so only share links with people you trust. A private album stays in this browser on this device and is not uploaded or visible to invite-link holders. Private albums are not protected by a login, do not sync to your other devices, and may be removed if you clear this site's browser data.

### Create an account and share with selected friends

1. Open the board link, press **Sign in**, then **New here? Create an account**.
2. Register with your own email, password (at least 6 characters), and unique username (3–20 letters, numbers, or underscores). Keep your password private.
3. Ask your friends to create accounts too, then add them in **Friends** using their exact usernames.
4. Open a private album and choose **Share with friends**. Select the accounts that should have access. A board invite link alone does not grant access to this album.

The selected-friend feature uses Firebase Authentication and the same Realtime Database as the public board; account-only album reads and writes rely on that project's Firebase rules. GitHub Pages publishes only the website files, not Firebase rules or authentication settings. Keep the existing account-only rules deployed when changing Firebase configuration. Changes sync when connected; the service worker caches the app shell for quicker loading, but collaborative updates still need an internet connection.

## Add it to a phone

- **iPhone:** Open the site in Safari, tap **Share**, then **Add to Home Screen**.
- **Android:** Open it in Chrome, tap **⋮**, then **Install app** or **Add to Home screen**.

## Storage

Shared photos are stored in the shared Realtime Database as image data, not in a separate photo-storage bucket. Private albums are stored locally in the browser's IndexedDB. The app allows up to 5 MB per selected photo and 200 photos or notes per album, but image data takes more space when encoded. Firebase's current no-cost Realtime Database tier includes 1 GB stored and 10 GB downloaded per month; usage above included quotas is metered on Blaze. A single database read is also limited to 256 MB. Because this app reads the whole shared board at once, around 35 full-size photos could approach that read limit even before the 1 GB storage quota. Actual capacity depends on photo sizes and other board content. Large uploads may exceed a browser's local offline-cache capacity, so keep the app open and online until they finish syncing. There is no unlimited storage tier. See [Firebase pricing](https://firebase.google.com/pricing) and [Realtime Database limits](https://firebase.google.com/docs/database/usage/limits), and check the rate for the database's region before enabling billing.

For a much larger photo library, move image files to Cloud Storage and keep only their URLs in the database. Cloud Storage is also metered and requires a billing-enabled Firebase project; don't enable it without reviewing the project's costs and access rules.
