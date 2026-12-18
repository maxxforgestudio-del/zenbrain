# Set up your own ZenBrain, step by step

This guide takes you from nothing to your own private ZenBrain that your AI apps share. You don't need to be a programmer: copy each block, paste it, and check the "You should see" line before moving on.

**What you'll end up with**

- Your own ZenBrain website, behind your password
- Notes encrypted on the server with a key only you have
- Your AI apps connected to the same memory
- An optional Mac app

Just want a look first? Do [Try it on your computer](#try-it-on-your-computer-first-optional) and stop there.

## Contents

0. [Try it on your computer first (optional)](#try-it-on-your-computer-first-optional)
1. [Get a server and a web address](#step-1-get-a-server-and-a-web-address)
2. [Log in to the server](#step-2-log-in-to-the-server)
3. [Install the basics](#step-3-install-the-basics)
4. [Download and build ZenBrain](#step-4-download-and-build-zenbrain)
5. [Create your vault](#step-5-create-your-vault)
6. [Make your encryption key and back it up](#step-6-make-your-encryption-key-and-back-it-up)
7. [Choose your password and save the settings](#step-7-choose-your-password-and-save-the-settings)
8. [Start ZenBrain](#step-8-start-zenbrain)
9. [Put it online with HTTPS](#step-9-put-it-online-with-https)
10. [Connect your AI apps](#step-10-connect-your-ai-apps)
11. [Start your first project](#step-11-start-your-first-project)
12. [Install the Mac app (optional)](#step-12-install-the-mac-app-optional)

Then: [backups](#back-up-your-notes), [updates](#update-zenbrain), [fixing problems](#fixing-problems).

---

## Try it on your computer first (optional)

You need [Node.js](https://nodejs.org) 20.9 or newer and [Git](https://git-scm.com).

```bash
git clone https://github.com/maxxforgestudio-del/zenbrain.git
cd zenbrain
npm install
npm run dev
```

Open <http://localhost:3000>. You're looking at made-up demo notes. This copy has no password and no encryption, so use it only to look around. Press `Ctrl+C` to stop it.

## Step 1: Get a server and a web address

1. Rent a small Linux server (a "VPS") from any hosting company. Pick **Ubuntu 26.04** or **Debian 13**, with at least **2 GB of memory**.
2. Get a web address for it. Either:
   - use the host name your provider gives the server, if it has one, or
   - buy a domain, and add an **A record** such as `brain.yourdomain.com` pointing to the server's IP address.
3. If your provider has a firewall page, allow ports **22**, **80** and **443**. Nothing else is needed.

Write down the server's **IP address** and your **web address**.

## Step 2: Log in to the server

Open Terminal (Mac or Linux) or PowerShell (Windows), with your IP address in place of `YOUR_IP`:

```bash
ssh root@YOUR_IP
```

Type `yes` if it asks about the fingerprint, then your server password. If your provider gave you a different user, log in as that user and run `sudo -i`.

**You should see** a prompt that ends in `#`. Everything through Step 9 is typed here, in this one window.

## Step 3: Install the basics

```bash
apt update && apt install -y git curl openssl caddy nodejs npm
node -v
```

**You should see** a version number of `v20.9` or higher. If it's lower, install a newer Node.js from [nodejs.org](https://nodejs.org/en/download) before you go on.

## Step 4: Download and build ZenBrain

This also makes a separate `zenbrain` user, so the app never runs as root.

```bash
adduser --system --group --home /srv/zenbrain zenbrain
git clone https://github.com/maxxforgestudio-del/zenbrain.git /opt/zenbrain
chown -R zenbrain:zenbrain /opt/zenbrain
cd /opt/zenbrain
runuser -u zenbrain -- env HOME=/srv/zenbrain npm ci
runuser -u zenbrain -- env HOME=/srv/zenbrain npm run build
```

**You should see** a list of pages and no red errors. It can take a few minutes.

## Step 5: Create your vault

The vault is the folder your notes live in. It's kept apart from the code, so updates never touch your notes.

```bash
mkdir -p /srv/zenbrain/vault /srv/zenbrain/auth
cp -R /opt/zenbrain/sample-vault/. /srv/zenbrain/vault/
```

That starts you off with the demo notes.

<details>
<summary>Prefer an empty vault? Run this as well.</summary>

```bash
find /srv/zenbrain/vault -name '*.md' -delete
```
</details>

## Step 6: Make your encryption key and back it up

```bash
node /opt/zenbrain/scripts/vault-crypt.mjs keygen > /etc/zenbrain.vault.key
chown root:zenbrain /etc/zenbrain.vault.key
chmod 640 /etc/zenbrain.vault.key
cat /etc/zenbrain.vault.key
```

**You should see** one line of 43 letters, numbers and symbols. That's your key.

> **Stop and save this key in a password manager now.** If you lose it, nobody can read your notes again. There is no reset.

Now encrypt the notes:

```bash
ZENBRAIN_VAULT_KEY_FILE=/etc/zenbrain.vault.key node /opt/zenbrain/scripts/vault-crypt.mjs encrypt /srv/zenbrain/vault
chown -R zenbrain:zenbrain /srv/zenbrain
chmod 700 /srv/zenbrain/auth
```

**You should see** `encrypt: 0 sealed, … changed`.

## Step 7: Choose your password and save the settings

First, your web address. Change it to yours, with no `https://`:

```bash
DOMAIN=brain.yourdomain.com
```

Next, the password you'll use to open ZenBrain and approve AI apps. Choose a long one. Paste this line, type the password, and press Enter. Nothing shows while you type.

```bash
read -rs PW
```

Now this block fills in the settings file. It stores only a scrambled version of your password.

```bash
cd /opt/zenbrain
cp deploy/zenbrain.env.example /etc/zenbrain.env
chmod 640 /etc/zenbrain.env
HASH=$(printf '%s' "$PW" | node scripts/hash-password.mjs)
TOKEN=$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')
sed -i "s|^ZENBRAIN_PUBLIC_URL=.*|ZENBRAIN_PUBLIC_URL=https://$DOMAIN|" /etc/zenbrain.env
sed -i "s|^ZENBRAIN_OWNER_PASSWORD_HASH=.*|ZENBRAIN_OWNER_PASSWORD_HASH='$HASH'|" /etc/zenbrain.env
sed -i "s|^ZENBRAIN_TOKEN=.*|ZENBRAIN_TOKEN=$TOKEN|" /etc/zenbrain.env
grep -c -E 'change-me|example.com|\$\.\.\.' /etc/zenbrain.env
```

**You should see** `0`, which means every placeholder was filled in.

Keep this window open: Step 9 uses the same password and address.

## Step 8: Start ZenBrain

```bash
cp deploy/zenbrain.service /etc/systemd/system/zenbrain.service
systemctl daemon-reload
systemctl enable --now zenbrain
sleep 5
curl -s http://127.0.0.1:3200/api/health
```

**You should see** a line that includes `"ok":true` and `"encrypted":true`.

## Step 9: Put it online with HTTPS

Caddy gets the security certificate for you.

> This replaces the server's Caddy settings. If the server already hosts other sites, add the block from `deploy/Caddyfile.example` to your existing `/etc/caddy/Caddyfile` by hand instead.

```bash
CHASH=$(caddy hash-password --plaintext "$PW")
sed -e "s|^brain.example.com|$DOMAIN|" -e "s|you \$2a.*|you $CHASH|" deploy/Caddyfile.example > /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && systemctl reload caddy
unset PW CHASH HASH TOKEN
```

**You should see** `Valid configuration`.

Open `https://` plus your web address in a browser and sign in:

- **Username:** `you`
- **Password:** the one from Step 7

**You should see** your notes floating as hearts. The first visit can take a minute while the certificate is made.

## Step 10: Connect your AI apps

Every app uses the same address, with your own web address in it:

```
https://brain.yourdomain.com/api/mcp
```

For each app:

1. Add the address as a custom connector, in the place shown below.
2. A pink ZenBrain page opens and names the app that's asking.
3. Type your ZenBrain password and press **Allow**. Only allow it if you just started connecting that app.

| App | Where to add it |
|---|---|
| ChatGPT | Settings → Apps → Advanced settings → turn on Developer mode → Create. Choose OAuth. |
| Claude (web, desktop and phone) | On claude.ai: Settings → Connectors → Add custom connector |
| Gemini | Settings → Connectors → + Custom |
| Any other app with custom connectors or "remote MCP servers" | Paste the same address |

Menus move around, and some apps offer custom connectors only on certain plans or in certain countries. If you can't find the option, check that app's help pages.

**For command-line tools, scripts and custom agents:** open `https://YOUR_ADDRESS/connections`, type a name under **Keys**, and press **Make key**. Copy the key right away, because it's shown once. The tool sends it as `Authorization: Bearer YOUR_KEY`. Give each tool its own key, and never paste a key into a chat.

**Check that it worked:** open `https://YOUR_ADDRESS/connections`. The app should be listed. Then ask it:

> Use ZenBrain to list my projects.

To cut an app off, press **Disconnect** next to it on that page.

## Step 11: Start your first project

1. In ZenBrain, press **Projects** at the top, then **+ New project**.
2. Give it a name and a sentence about what it is, and press **Create**.
3. In any connected app, say:

> Read my project "NAME" in ZenBrain, then help me with the next step. Before you finish, log what you did in ZenBrain.

4. Open a different app and ask it to read the same project. It picks up where the first one stopped.

**Leave a message for another AI.** Your AIs check their messages when they start. You can ask one to pass something on:

> In ZenBrain, send a message to Gemini: review the landing page copy before Friday.

Or press **Messages** at the top of ZenBrain and use **+ Write to an AI**. A message can go to one AI by name, or to `all`. The badge on **Messages** shows messages waiting for you.

**Keep passwords and keys in Secrets, not in notes.** Press **Secrets** at the top of ZenBrain to add one, or ask an AI to save one with `secret_save`. When an AI needs a secret:

1. It asks you for the access code.
2. Open **Secrets** and copy the code shown there. Only you can see it, behind your login.
3. Paste it to the AI. It works for one request, and a new code appears the moment it's used.

Press **New code** to cancel a code you've shared. After 5 wrong codes, secret access locks for 15 minutes. The access log shows which AI read what, and when. A secret an AI reads ends up in that AI's chat, so only share the code with apps you trust.

## Step 12: Install the Mac app (optional)

On your Mac, open Terminal. This needs Apple's free command line tools, and macOS 13 or newer.

```bash
xcode-select --install
```

Finish that installer (if it says the tools are already installed, carry on), then:

```bash
git clone https://github.com/maxxforgestudio-del/zenbrain.git
cd zenbrain
./mac/build.sh https://YOUR_ADDRESS
cp -R mac/build/ZenBrain.app /Applications/
open /Applications/ZenBrain.app
```

Sign in with the username `you` and your ZenBrain password. The app saves them in your Mac's Keychain.

---

## Back up your notes

On the server, this makes one file holding every note, still encrypted:

```bash
tar czf /root/zenbrain-notes-$(date +%F).tar.gz -C /srv/zenbrain vault
```

Then run this on your own computer to download it:

```bash
scp "root@YOUR_IP:/root/zenbrain-notes-*.tar.gz" .
```

A backup is useless without the key from Step 6, so keep both, in different places. Note titles are file names, and those aren't encrypted.

**To read your notes as plain Markdown** (for example in Obsidian), unpack a backup on your own computer inside the `zenbrain` folder and run:

```bash
read -rs ZENBRAIN_VAULT_KEY && export ZENBRAIN_VAULT_KEY
node scripts/vault-crypt.mjs decrypt ./vault
```

Paste the key when the first line waits for it.

## Update ZenBrain

On the server:

```bash
cd /opt/zenbrain
runuser -u zenbrain -- env HOME=/srv/zenbrain git pull
runuser -u zenbrain -- env HOME=/srv/zenbrain npm ci
runuser -u zenbrain -- env HOME=/srv/zenbrain npm run build
systemctl restart zenbrain
```

Your notes, key and settings aren't touched.

**Updating from a version without Messages?** Add `/api/messages` to the `@ai` line in `/etc/caddy/Caddyfile`, the same way it appears in `deploy/Caddyfile.example`, then run `systemctl reload caddy`. Without it, AIs that use plain web requests can't reach their messages. Connector apps work either way.

## Fixing problems

| What you see | What to do |
|---|---|
| The site doesn't open at all | Check that your web address points to the server's IP, and that ports 80 and 443 are open. Then run `systemctl status caddy`. |
| A 502 error | ZenBrain isn't running. Run `journalctl -u zenbrain -n 30` to see why. |
| The log says `permission denied` for the vault key | Run `chown root:zenbrain /etc/zenbrain.vault.key && chmod 640 /etc/zenbrain.vault.key`, then `systemctl restart zenbrain`. |
| The build stops with `Killed` | The server ran out of memory. Use one with at least 2 GB. |
| The site keeps rejecting your password | Set `DOMAIN` and `PW` again as in Step 7, then repeat the rest of Step 9. |
| The pink page says the password isn't right | Repeat Step 7, run `systemctl restart zenbrain`, then repeat Step 9 so both use the same password. Step 7 also makes a new master token. |
| "Too many wrong passwords" | Wait 15 minutes. |
| An app can't connect, and no pink page opens | Run `journalctl -u zenbrain -n 50 \| grep oauth`. No lines means the app never reached your server, so check the address you pasted. |
| "This note is encrypted and ZenBrain has no vault key" | The `ZENBRAIN_VAULT_KEY_FILE` line is missing from `/etc/zenbrain.env`. Put it back and restart. |

After changing `/etc/zenbrain.env`, always run `systemctl restart zenbrain`.
