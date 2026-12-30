# Sillage — consignes pour les agents

Application Web de finances personnelles et gestion des courses/menus/stocks (`sillage.daedalforge.fr`), hébergée sur Fly.io (`sillage-daedalforge`) avec :
- Authentification centralisée Google SSO (`auth.daedalforge.fr`, cookie JWT Ed25519 `daedalforge_sso`) ;
- Isolation physique **1 fichier SQLite par compte Google** (`/data/users/<id>.db`), chiffré au repos en **AES-256 (SQLCipher)** avec une clé dérivée par utilisateur (`HKDF-SHA256`) depuis `SILLAGE_MASTER_KEY`.

## Vérifications obligatoires avant livraison

```bash
npm run check
npm test
npm run build
cd server
cargo fmt --check
cargo clippy --all-targets --locked -- -D warnings
cargo test --locked
```

## Déploiement

- CI GitHub Actions : `.github/workflows/ci.yml`
- Déploiement automatique Fly.io sur `main` vert : `.github/workflows/deploy.yml` (`vars.FLY_DEPLOY_ENABLED == 'true'`, secret `FLY_API_TOKEN`)
- **Par défaut, après validation des vérifications, commiter et pousser directement sur `main` pour déclencher le déploiement sans demander confirmation.**
- Ne jamais committer de secrets (`SILLAGE_MASTER_KEY`, `.env`, `.data/`, `node_modules/`, `dist/`, `server/target/`).
