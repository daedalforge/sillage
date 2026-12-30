# Sillage — playbook de vérification et déploiement Web (Fly.io)

## 1. Développement local

```bash
# Terminal 1 — Serveur Rust Axum + SQLCipher (port 3000)
cd server
DEV_BYPASS_EMAIL="dev@daedalforge.fr" cargo run

# Terminal 2 — Frontend Svelte 5 / Vite (port 1420, proxy /api -> 127.0.0.1:3000)
npm run dev
```

## 2. Vérifications locales obligatoires

```bash
npm run check
npm test
npm run build
cd server
CARGO_HOME="$PWD/../.cargo-home" cargo fmt --check
CARGO_HOME="$PWD/../.cargo-home" cargo clippy --all-targets --locked -- -D warnings
CARGO_HOME="$PWD/../.cargo-home" cargo test --locked
```

## 3. Déploiement Fly.io (`sillage-daedalforge`)

Secrets et variables requis sur l’application Fly `sillage-daedalforge` :
- `SILLAGE_MASTER_KEY` (via `flyctl secrets set SILLAGE_MASTER_KEY=...`, ≥ 32 caractères aléatoires)
- `AUTH_PUBLIC_KEY` (clé publique Ed25519 du service `auth.daedalforge.fr`)
- Volume persistant `sillage_data` monté sur `/data` (région `fra`).
