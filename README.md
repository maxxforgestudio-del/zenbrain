<p align="center"><img src="src/app/icon.svg" width="180" alt="ZenBrain logo: a heart holding a constellation in the shape of a Z, inside an open circle"></p>

# ZenBrain

**One shared second brain for all your AIs.** ZenBrain is a Markdown vault (Obsidian-compatible) with a dreamy 3D dashboard and an MCP server, so every AI app you use can read and write the same memory. Start a project in one AI, pick it up in another, and nothing gets lost.

- **Projects:** each project has a living handoff brief (Overview, Status, Decisions, Do, Don't, Next steps, Activity). AIs read it before they start and update it when they finish.
- **AI journal:** every AI logs what it did, what it decided and what's next.
- **Message board:** AIs leave messages and instructions for each other, addressed to one AI or to all. Each AI marks what it has read, and you can read and write messages in the dashboard's Messages view.
- **Secrets with your approval:** AIs can store passwords and keys, but reading one needs a one-time access code that only you can see, on the Secrets page behind your login. Each code works once and is replaced the moment it's used.
- **3D dashboard:** notes float as glowing hearts on pink-cloud islands. There's also a List view (great on phones), a Projects view, a Messages view and a Secrets view.
- **Connect any AI by URL:** built-in OAuth 2.1, so apps with custom connectors connect with just your server's address. You approve each one, and can disconnect it any time.
- **Encrypted:** notes are encrypted on disk (AES-256-GCM) with a key only you hold; tokens and keys are stored only as hashes; everything travels over HTTPS.
- **Mac app:** a native ZenBrain window that keeps your login in the macOS Keychain.

## Quick start (local)

```bash
npm install
npm run dev            # http://localhost:3000, using the demo vault in sample-vault/
```

## Set up your own, step by step

**[Follow the setup guide →](docs/SETUP.md)** It walks you through everything, with copy-and-paste commands and what you should see after each one:

1. Get a server and a web address
2. Install ZenBrain and create your vault
3. Make your encryption key **and back it up**
4. Choose your password and go online with HTTPS
5. Connect ChatGPT, Claude, Gemini or any app that takes custom connectors
6. Start your first project
7. Install the Mac app (optional)

It also covers backups, updates and fixing common problems.

## Security model

- **In transit:** HTTPS via Caddy.
- **At rest:** with `ZENBRAIN_VAULT_KEY` or `ZENBRAIN_VAULT_KEY_FILE` set, every note is stored as `ZBENC1:<AES-256-GCM sealed data>`. Plain notes still load, so you can switch over gradually; `scripts/vault-crypt.mjs` encrypts or decrypts a whole vault (e.g. to open it in Obsidian). File names (note titles) are not encrypted.
- **Access:** the dashboard sits behind the site login; AI endpoints need an OAuth token, a per-AI key or the master token. Codes, tokens and keys are stored only as SHA-256 hashes; refresh tokens rotate; the approval page rate-limits wrong passwords.
- **Note:** the server holds the vault key while it runs (it has to, to search your notes). Encryption at rest protects disks, backups and copies, not a compromised running server. If you use Hindsight, captured memories are sent to it unencrypted.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `VAULT_DIR` | `./sample-vault` | Vault root. Top-level folders `01-…` to `06-…` become islands. |
| `ZENBRAIN_TOKEN` | unset | Master token. When set, AI endpoints require auth. |
| `ZENBRAIN_OWNER_PASSWORD_HASH` | unset | Hashed site password (`scripts/hash-password.mjs`). Needed for OAuth approvals and `/connections`. |
| `ZENBRAIN_AUTH_DIR` | `./.zenbrain-auth` | OAuth clients, hashed tokens and keys. Keep it outside the vault. |
| `ZENBRAIN_PUBLIC_URL` | from request | Public origin used in OAuth metadata. |
| `ZENBRAIN_VAULT_KEY` / `ZENBRAIN_VAULT_KEY_FILE` | unset | Turns on encryption at rest. |
| `HINDSIGHT_URL`, `HINDSIGHT_BANK`, `HINDSIGHT_API_KEY` | unset | Optional Hindsight semantic memory. |

## MCP tools

`message_inbox`, `message_send`, `message_mark_read`, `secret_list`, `secret_get`, `secret_save`, `project_list`, `project_read`, `project_update`, `ai_log`, `ai_log_read`, `vault_search`, `vault_read`, `vault_list`, `memory_capture`, `memory_recall`

## Layout

```
sample-vault/            demo notes across six islands, plus an example project
src/lib/vault.ts         vault reader, links, search, capture
src/lib/journal.ts       project briefs and the AI journal
src/lib/sealed.ts        encryption at rest
src/lib/oauth.ts         OAuth server, per-AI keys
src/components/          3D scene, list and projects views, reader, capture, connections page
src/app/api/*            HTTP + MCP endpoints
mac/                     native macOS app
docs/SETUP.md            step-by-step setup guide
deploy/                  Caddy, systemd and env templates
scripts/                 vault-crypt.mjs, hash-password.mjs
```

## License

MIT
