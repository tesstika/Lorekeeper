# Group chronicles

## Start the server

Use Node.js 24.12 or newer. Run `npm ci`, `npm run build`, and `npm run build:server`. For a private local studio, run `npm start` or open `start.bat` on Windows. To accept connections from other devices, run `npm run start:lan`.

Open the **private studio link** printed in the terminal. The Windows launcher opens this link automatically. The link authorizes the browser to manage the entire library. Keep it private. The browser removes the fragment and keeps an HttpOnly owner cookie. A new server process issues a fresh sign-in link. Previously authorized browsers retain their session.

If the server picked a VPN or virtual network adapter, replace the host in your private link with the address your friends can reach. For a hosted deployment, use your HTTPS origin and preserve the original Host header when forwarding requests. Forward event streams without buffering. Each room uses one server process for subscriptions and the turn queue. Plain HTTP does not encrypt traffic. Use it only on a trusted LAN.

## Invite players

1. Configure provider keys and models in Settings. Two-pass generation also needs an Ollama helper that supports thinking.
2. Open **Lobbies** and choose **New group lobby**. The host and each AI occupy one seat. Leave room for guests. Each AI uses a snapshot of its Codex card.
3. Choose the code next to the room title to copy the invitation. Share only this link or the six-character code. Friends can enter the code on the server home page.
4. Choose **Speak** beside an AI for a manual turn. In **Queue**, select additional speakers while one is writing. Automatic replies cycle through the AI cast after human messages. **Stop** cancels the active reply and clears the queue.

Closing a guest tab marks that player offline and retains their seat for reconnection. Leaving the room or removing a guest releases the seat. Rotate the invitation to invalidate the old link and lock the lobby to block new joins. Archiving makes the transcript read-only.

Room data and completed messages are saved in the studio SQLite database. Presence, typing, queued turns and unfinished responses are temporary. Guests can see shared prose and the thinking veil. Keep private details out of shared prompts.

## Verification

Run `npm test` and `npm run verify` after building. Set `CAMOUFOX_PATH` when the Camoufox executable is outside the default cache. Set `GROUP_ONLY=1` to run the two-context lobby checks separately. Run `node scripts/verify-group-http.mjs` to exercise a non-secure origin with Chromium on loopback.
