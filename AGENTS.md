# AGENTS.md

## Project Rules

- **Stack:** Express.js + TypeScript, MongoDB native driver, modular pattern (`modules/<name>/{route,controller,service}`).
- **Config:** All secrets and config must be read from `process.env` only. Never hardcode keys.
- **Roles:** Exactly three roles: `admin`, `seller`, `buyer`.
- **Auth:** Never trust a role or userId sent by the client. Always derive identity and role from the verified token/session and the database.
- **Collections (6):** `users`, `sellerApplications`, `products`, `orders` (payment embedded), `reviews`, `categories`.
- **Commits:** Commit after each completed task with a descriptive message (minimum 12 commits).
- **Style:** Do not write long explanations. Write code, then commit.
