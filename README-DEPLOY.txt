E89 COMBAT ENGINE — DEPLOYMENT GUIDE (100% HIDDEN API)
=======================================================

Why "SYNC LIVE" showed that message inside Gemini's Preview:
- Gemini's Preview window only renders static HTML in your browser (no Node.js server runs inside the preview sandbox).
- Because you asked to keep your API 100% hidden from visitors, the API URL CANNOT be placed inside index.html (otherwise anyone pressing F12 -> Network in Chrome would see the external API URL).
- Instead, index.html talks ONLY to your own server route (`/api/sync`), and `server.js` calls the private endpoint secretly on the backend.

HOW TO RUN LOCALLY OR PUT ONLINE (Render / Railway / VPS):
1. Extract `e89-combat-engine-web.zip` into a folder.
2. Rename `.env.example` to `.env` and paste your real endpoint URL:
   SYNC_ENDPOINT=https://your-real-character-endpoint-here
3. Install & start:
   npm install
   npm start
4. Open http://localhost:3000 — click SYNC LIVE, enter any E89 nickname, and it will pull live stats while visitors only ever see `/api/sync` on your own domain!
