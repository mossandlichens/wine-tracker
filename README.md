# Wine Tracker

Tasting notes for WSET Level 3 study. Members write notes in the order of the WSET tasting card and search them later.

- Spec: [Confluence](https://mossandlichens.atlassian.net/wiki/spaces/WINE/pages/7832077)
- Tasks: [Jira](https://mossandlichens.atlassian.net/browse/WINE-1)

The WSET tasting card may only be reproduced with WSET's written permission. The app sends its terms to signed-in members only, but anyone with an email address can become a member. Ask WSET for permission before you share the app.

## Run it on the server

Each merge to `main` publishes a private image, `ghcr.io/mossandlichens/wine-tracker`. The server needs `docker login ghcr.io` with a token that has `read:packages`.

1. Copy `compose.yaml` to the server. If port 3000 is taken, change the first `3000` under `ports`.
2. Add this to the `apps.mossandlichens.com` block of the Caddyfile, then reload Caddy:

   ```
   redir /wine-tracker /wine-tracker/
   handle /wine-tracker/* {
       reverse_proxy 127.0.0.1:3000
   }
   ```

3. Run `docker compose up -d`, then `docker compose logs`. The log shows a link for creating the owner's account. It works once. Until it is used, each restart prints a new one.
4. Set up emails as described below, so that people can create an account. As the owner, you can remove a member's access under **Account**.

If Caddy itself runs in Docker, put both containers on one network and use `wine-tracker:3000` instead of `127.0.0.1:3000`.

**Sending emails:** anyone can create an account by confirming their email address, or choose a new password. The app sends these emails from support@mossandlichens.com through Strato. It reads the password of that mailbox from an encrypted file, which you make with OpenSSL. Without that file, only the owner has an account.

Run this in Bash, in the folder with `compose.yaml`:

1. Make a random key, in a folder of its own:

   ```
   sudo mkdir -p /etc/wine-tracker &&
   sudo openssl rand -hex -out /etc/wine-tracker/mail.key 32
   ```

2. Type the mailbox password and encrypt it into `mail/mail-password.enc`. It is not shown, and does not end up in the shell's history:

   ```
   (
     sudo mkdir -p mail
     IFS= read -rsp 'Mailbox password: ' PW; echo
     printf %s "$PW" | sudo openssl enc -aes-256-cbc -pbkdf2 -a -pass file:/etc/wine-tracker/mail.key -out mail/mail-password.enc
   )
   ```

3. Let only the app read both files. It runs as user 1000 in the container:

   ```
   sudo chown 1000 /etc/wine-tracker/mail.key mail/mail-password.enc &&
   sudo chmod 400 /etc/wine-tracker/mail.key mail/mail-password.enc
   ```

4. Start the app with them, and send a test email to the mailbox itself:

   ```
   docker compose up -d --force-recreate &&
   docker compose exec wine-tracker npm run test-mail
   ```

To see what is in the file, run `sudo openssl enc -d -aes-256-cbc -pbkdf2 -a -pass file:/etc/wine-tracker/mail.key -in mail/mail-password.enc`. This shows the password. When the password changes, repeat steps 2 to 4.

Never back up the key and the encrypted file to the same place: together they give the password away. For the same reason, this does not protect it from someone who controls the server.

**Updating:** `docker compose pull && docker compose up -d`

**Backing up everyone's notes:** all data is in one SQLite file in the `wine-tracker-data` volume. This writes a consistent copy next to it:

```
docker compose exec wine-tracker node -e "new (require('node:sqlite').DatabaseSync)('/data/wine-tracker.db').exec(\"VACUUM INTO '/data/backup-' || strftime('%Y%m%d%H%M%S') || '.db'\")"
```

Then copy it off the server with `docker compose cp`.

**Owner forgot the password:** `docker compose exec wine-tracker npm run reset-link -- owner@example.com`

**Good to know:** all apps on apps.mossandlichens.com share one web address, so the browser does not separate them from each other. Only put apps there that you trust.

## Work on it

Needs Node 24. The server runs its TypeScript files directly, without a build step.

```
npm install
npm start        # the API, on port 3000. Prints the owner link; open it on port 5173
npm run dev      # the web app, on port 5173
npm run typecheck
npm test
npm run build && npx playwright install chromium && npm run e2e
```

- `shared/` has the note's fields and the search, used by both sides.
- `server/` has sign-in, emails and storage.
- `web/` has the app. Code loaded after sign-in is built into `dist/members/`, which the server only sends to members.
