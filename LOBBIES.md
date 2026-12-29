# Group chronicles

## Start the server

Use Node.js 24.12 or newer. Run `npm ci`, `npm run build`, and `npm run build:server`. Start a private local studio with `npm start`. On Windows, run `.\start.ps1` or double-click `start.cmd`. The launcher installs missing dependencies and builds missing output on the first run. To accept connections from other devices, run `.\start.ps1 -Lan` or `npm run start:lan`.

Open the **private studio link** printed in the terminal. The Windows launcher opens this link automatically. The link authorizes the browser to manage the entire library. Keep it private. The browser removes the fragment and keeps an HttpOnly owner cookie. A new server process issues a fresh sign-in link. Previously authorized browsers retain their session.

To pair **your own phone** on the same trusted Wi-Fi, start with `npm run start:lan`. Open **Settings → Studio & Sharing** in the authorized browser, copy **Private Owner LAN Link** and open it on the phone. Check that the address belongs to the host's Wi-Fi or Ethernet adapter if it has several networks. Never send anyone a URL containing `#owner=`. Plain HTTP does not encrypt traffic.

For a hosted deployment, use your HTTPS origin and preserve the original Host header when forwarding requests. Forward event streams without buffering. Each room uses one server process for subscriptions and the turn queue.

## Invite players

1. Configure provider keys and models in Settings. Two-pass generation also needs an Ollama helper that supports thinking.
2. Open **Lobbies** and choose **New group lobby**. The host and each AI occupy one seat. Leave room for guests. Each AI uses a snapshot of its Codex card.
3. Choose the code next to the room title to copy the invitation. Share only this link or the six-character code. Friends can enter the code on the server home page.
4. Choose **Speak** beside an AI for a manual turn. In **Queue**, select additional speakers while one is writing. Automatic replies cycle through the AI cast after human messages. **Stop** cancels the active reply and clears the queue.

Closing a guest tab marks that player offline and retains their seat for reconnection. Leaving the room or removing a guest releases the seat. Rotate the invitation to invalidate the old link and lock the lobby to block new joins. Archiving makes the transcript read-only. Choose **Lobbies → Archived → Restore lobby** to resume play. **Delete lobby** permanently removes the room, its messages and attachments and disconnects everyone.

Use **Edit lobby** in the inspector to change the title, opening, seat count, cover, turn mode or temperature. Temperature applies to every AI in the room. A pencil beside an AI opens its settings. Keep at least one AI, stop an active speaker before replacing it and free occupied seats before shrinking the room. Changes appear for everyone. Anyone with the invitation can see the title, occupancy and a small cover preview. Full covers require room access.

At the join gate, only your name is required. Expand **Character details** for personality, voice, backstory and notes. In **Scene cast**, use the pencil beside your seat to edit your persona. Hosts can also edit guest seats. **Everyone in the room and the selected AI provider can see the shared profile, including notes and secrets.** Choosing a Studio persona copies its full profile into the room. Changes stay in that lobby and earlier messages keep their original names.

Room data and completed messages are saved in the studio SQLite database. Presence, typing, queued turns and unfinished responses are temporary. Guests can see shared prose and the thinking veil. Keep private details out of shared prompts.

Use the pencil on a message to edit its prose. Guests can edit their own lobby messages. In guest solo chats, **Save & regenerate** replaces later turns with a new response. Only the Studio owner can edit an AI reply’s existing **Thinking veil** in Studio or a lobby. Saved lobby edits are visible to everyone in that room.

The owner can open **Prompt preview** from the lobby header or **Turn director** in any room. The preview starts with the first AI in the room, or the lobby’s first AI if none are present. Choose any AI to inspect its system prompt, the current room’s dialogue and the estimated token budget. A label shows when the AI is elsewhere. Previewing a character leaves everyone in place. The preview shows attached images and omits any captions or two-pass notes that would be generated during a live request.

## Rooms and dice

Each lobby starts in **Main hall**. Choose **Add room** to create up to 12 rooms per lobby. Select a room in the strip below the title or in **Rooms** to move there. The badge counts messages that arrived while you were elsewhere during this visit. Anyone in the lobby can enter a room and read its history. The host can rename rooms, move participants using the menu under their names and delete a non-default room. Deletion erases that room’s history and returns its occupants to the main room.

Each room has its own conversation, typing indicators and speaker queue. The mode applies across the lobby. An AI receives the shared premise, its own card, the current room’s description, occupants and conversation, and the names of other rooms. When the last participant leaves, including AI seats, the room goes dormant. If it has history, the first message, AI reply or dice roll of the next visit adds a **Scene resumed** divider naming the first entrant. Visiting without posting leaves the timeline unchanged.

Choose the dice icon beside the attachment button to roll in a lobby or solo chat. Select a die, an optional check and a modifier from −20 to +20. The server rolls before the animation starts. On percentile dice, 00 and 0 mean 100. AI replies can request checks too. Reduced motion skips the throw and reveals the card immediately.

## Share an image

Use the image button or paste into the composer. Each message accepts up to four PNG, JPEG, GIF or WebP images, up to 8 MB and 24 megapixels each. Review the thumbnails before sending. Select a thumbnail in the conversation to enlarge it.

Lorekeeper optimizes images as still WebP files. Room members can view shared images. Vision models receive the image, and text-only models need image captions enabled with Moondream2 installed in Ollama. Guest solo images are stored with the scene in the browser and sent through the host for processing. Browser storage limits apply.

## Guest solo play

Guests can open the server home page or use **Leave lobby** and choose **Solo 1-on-1 RP**. Pick a character, enter a name and persona, then choose a provider, model and thinking mode. Open the inspector from the chat header to adjust provider, model, temperature, maximum output and thinking for this scene. The composer also has a quick thinking control. A provider marked **Not configured by host** needs setup on the host. **New solo chat** also lists saved scenes for resuming or deleting. **Switch to Group Lobby** returns to the welcome screen.

**Context budget** limits the conversation sent to the model. Auto uses the model's context window. Output and thinking tokens take up part of that budget. If the scene no longer fits, increase the budget or reduce the output reserve.

Use the pencils next to **Preset** and **Persona** to edit the active choices, or choose **+ New preset** or **+ New persona** from their menus. Editing Chiaroscuro creates a copy. Selecting a preset sets the temperature and output limit, which you can then adjust for this chat. Models only receive the sampling options they support. Each chat keeps its own copy of the active preset and persona. Saved presets and personas remain available in this browser even after deleting a chat.

Solo history is saved in this browser profile's local storage for this exact server address. Anyone using the same profile can read it. Changing the tunnel address or clearing site data can make previous scenes unavailable. Requests pass through the host server to the chosen provider. Guest scenes do not enter the owner's chronicle library.

**Guest solo is enabled by default.** Anyone who can reach the home page can view character names, portraits, descriptions, taglines and greetings, see available models and generate replies at the host's expense without an invite code. Review those fields before sharing. Disable **Allow guest 1-on-1 solo RP** under **Settings → Studio & Sharing** to block guest solo requests. A lobby lock only controls group joins.

## Play from another house

Use the port printed by Lorekeeper if it differs from 3000. Your friend needs the address reachable from their device and the six-character room code for group play. An address copied from the host's browser may point to a network the friend cannot reach.

### Porthole (Steam)

1. Both players should use compatible [Porthole builds](https://store.steampowered.com/news/app/4963920/view/715672270074282100). On the host PC, run `npm start` and confirm that `http://127.0.0.1:3000/` opens locally.
2. Share a TCP forward in Porthole to the host's `127.0.0.1:3000` and invite your friend. Forward only the Lorekeeper port.
3. Your friend accepts and opens the **local address shown on their PC**, for example `http://127.0.0.1:3000/`. If that port is in use, choose a different local port and use it in the browser.
4. They enter the group code or choose solo play. A connection forwarded from loopback still requires the owner's HttpOnly cookie to access the studio. Stop forwarding when the session ends.

### Cloudflare Quick Tunnel for phones

Start Lorekeeper with `npm start`. With [cloudflared installed](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/), run this command in a second terminal and keep it open.

```sh
cloudflared tunnel --url http://localhost:3000
```

Send the generated HTTPS address to your friend. They can open it in a phone browser and enter the code, or follow a link like `https://example.trycloudflare.com/lobby/K7M4P2` with the actual hostname and code. The URL is public. Review guest solo access first and stop the tunnel with Ctrl+C afterward.

[Quick Tunnels do not support server-sent events](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/). On `*.trycloudflare.com`, the stage refreshes snapshots about every 1.2 seconds. Replies may arrive in batches. Use Porthole or Tailscale for live token streaming.

### Tailscale

Install Tailscale on both devices. Run `npm run start:lan` on the host. In the Tailscale admin console, [share just the host machine](https://tailscale.com/docs/features/sharing) with the friend and have them accept. Restrict access with Tailscale policy and the host firewall to TCP port 3000 for the intended devices. Your friend opens `http://<host-tailscale-ip>:3000/` using the host's Tailscale address, then enters the code or chooses solo. Revoke the share when it is no longer needed.

## Verification

Run `npm test` and `npm run verify` after building. Set `CAMOUFOX_PATH` when the Camoufox executable is outside the default cache. Set `GROUP_ONLY=1` to run the two-context lobby checks separately. Run `node scripts/verify-group-http.mjs` to exercise a non-secure origin with Chromium on loopback. Set `TEST_POLLING=1` to simulate a Quick Tunnel hostname locally.
