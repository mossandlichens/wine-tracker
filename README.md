# Wine Tracker

Wine Tracker is a small web app for your wine notes. Write down each wine you taste, in your own words. Later, search your notes to find it again.

It works on a phone and on a computer. The live app is at https://apps.mossandlichens.com/wine-tracker/.

<p>
  <img src="docs/screenshots/list.png" width="24%" alt="The list of tasting notes, with a search box and filters">
  <img src="docs/screenshots/wine.png" width="24%" alt="Step 1: the name, type and other details of the wine">
  <img src="docs/screenshots/tasting.png" width="24%" alt="Step 2: how the wine looks, smells and tastes">
  <img src="docs/screenshots/verdict.png" width="24%" alt="Step 3: a rating in stars, and whether to drink it again">
</p>

## What you can do

- **Write a note in three short steps:** the wine, how it tastes, and your verdict. Only the name of the wine is required.
- **Find a note:** search for any word, or filter by type, grape, place or rating.
- **Keep writing without a connection:** if it drops while you write, the app keeps your changes and saves them later.
- **Export your notes:** download them all as a zip file. You can restore them from the same file.
- **Create an account with your email address:** only you can see your notes in the app.

<img src="docs/screenshots/sign-in.png" width="24%" alt="The page for signing in or creating an account">

## For developers

You need [Node.js](https://nodejs.org/) 24 or newer. To host the app, you need [Docker](https://docs.docker.com/get-started/get-docker/).

### Run it locally

1. Get the code and install the packages:

   ```
   git clone https://github.com/mossandlichens/wine-tracker.git
   cd wine-tracker
   npm install
   ```

2. Build the web app and start the server:

   ```
   npm run build
   npm start
   ```

3. The server prints a link. Open it to create the first account, which is the owner's account. The link works once.

The app is now at http://localhost:3000. Your notes are in the `data` folder. Only the owner can have an account until you [host the app with emails](#put-it-on-a-server).

**To change the web app,** keep the server running and run `npm run dev` in a second terminal. Then open http://localhost:5173, where you see your changes at once. After a change to the server, stop it and run `npm start` again.

### Test it

Check the types and run the tests:

```
npm run typecheck
npm test
```

Run the tests in a real browser. The first command is needed only once:

```
npx playwright install chromium
npm run build
npm run e2e
```

GitHub runs all these checks on every pull request.

### Find your way in the code

| Folder | What is in it |
| --- | --- |
| `shared/` | The fields of a note, search and export. The server and the web app both use them. |
| `server/` | Accounts, emails and storage. Node runs these TypeScript files directly. |
| `web/` | The web app, made with React. |
| `test/` | Tests for the server, search, saving and export. |
| `e2e/` | Tests in a real browser. |

## Host it yourself with Docker

### Try it on your computer

Run this in the folder with the code:

```
docker build -t wine-tracker .
docker run --rm -p 3000:3000 -v wine-tracker-try:/data wine-tracker
```

Open the link that it prints. Press Ctrl+C to stop. Your notes stay in the Docker volume `wine-tracker-try`.

### Put it on a server

You need a Linux server with Docker, and a web server with HTTPS, such as [Caddy](https://caddyserver.com/).

The app comes as a public Docker image, `ghcr.io/mossandlichens/wine-tracker`. You do not need to sign in to get it. Each merge to `main` publishes a new one.

All files are in one folder on the server:

| File | What it is |
| --- | --- |
| `docker-compose.yml` | Tells Docker how to run the app |
| `.env` | Your settings, and the key for the mail password |
| `mail-password.enc` | The encrypted password of the mailbox that sends the emails |

Run the commands below in Bash, in this folder.

#### 1. Get the files

```
mkdir wine-tracker && cd wine-tracker
curl -fO https://raw.githubusercontent.com/mossandlichens/wine-tracker/main/docker-compose.yml
curl -fo .env https://raw.githubusercontent.com/mossandlichens/wine-tracker/main/.env.example
chmod 600 .env
```

#### 2. Change the settings

Open `.env` in an editor. It is set up for apps.mossandlichens.com. For another server, change these values:

| Value | What it is |
| --- | --- |
| `PUBLIC_URL` | The full web address of the app |
| `SMTP_HOST` and `SMTP_PORT` | The mail server that sends the emails |
| `SMTP_USER` | The mailbox that sends the emails |

Leave `MAIL_KEY` empty for now. If port 3000 is already used on your server, change the first `3000` in `docker-compose.yml` to a free port, for example `127.0.0.1:8096:3000`.

#### 3. Encrypt the mail password

People get an email to create an account or to choose a new password. To send it, the app needs the password of your mailbox. You store this password in an encrypted file.

1. Make a random key. This writes it into `.env`:

   ```
   sed -i "s/^MAIL_KEY=.*/MAIL_KEY=$(openssl rand -hex 32)/" .env
   ```

2. Type the mailbox password. The screen does not show it. This makes the encrypted file `mail-password.enc`:

   ```
   (
     export MAIL_KEY=$(sed -n 's/^MAIL_KEY=//p' .env)
     IFS= read -rsp 'Mailbox password: ' PW; echo
     printf %s "$PW" | openssl enc -aes-256-cbc -pbkdf2 -a -pass env:MAIL_KEY -out mail-password.enc
     chmod 644 mail-password.enc
   )
   ```

Keep `.env` secret. Anyone who has both files can read the password, so do not share the folder or put both files in the same backup.

To use the app without emails, run `touch mail-password.enc` instead. Then only the owner can have an account.

#### 4. Connect your web server

Send visitors from your web server to the app. For Caddy, add this to the block of your domain in the Caddyfile and reload Caddy:

```
redir /wine-tracker /wine-tracker/
handle /wine-tracker/* {
    reverse_proxy 127.0.0.1:3000
}
```

If you chose another port in step 2, use it here too. If Caddy also runs in Docker, put both containers on one network and use `wine-tracker:3000` instead of `127.0.0.1:3000`.

#### 5. Start the app

```
docker compose up -d
docker compose logs
```

The log shows a link. Open it to create the owner's account. The link works once. Until you use it, each restart prints a new one.

Then send a test email. It goes to the mailbox itself:

```
docker compose exec wine-tracker npm run test-mail
```

### Look after it

**Update the app:**

```
docker compose pull && docker compose up -d
```

**Change a setting or the mail password:** edit `.env`, or repeat the second command of step 3. Then start the app again:

```
docker compose up -d --force-recreate
```

**Back up all notes.** This makes a copy of the database in the `/data` folder of the container:

```
docker compose exec wine-tracker node -e "new (require('node:sqlite').DatabaseSync)('/data/wine-tracker.db').exec(\"VACUUM INTO '/data/backup-' || strftime('%Y%m%d%H%M%S') || '.db'\")"
```

Then copy the folder to the server. Keep the file that starts with `backup-` in a safe place:

```
docker compose cp wine-tracker:/data ./wine-tracker-backup
```

**Reset the owner's password.** Use the owner's email address. This prints a link to choose a new password:

```
docker compose exec wine-tracker npm run reset-link -- owner@example.com
```

**Remove a member:** sign in as the owner, open **Account** and choose **Remove access**.

**Share a domain only with apps you trust.** Apps on the same domain, such as `example.com/wine-tracker/` and `example.com/other/`, are not protected from each other in the browser.
