# Sillage — consignes de livraison pour les agents

## Lecture obligatoire

- **Avant toute action**, lire intégralement [`PLAYBOOK.md`](PLAYBOOK.md) à la racine du
  projet et suivre sa procédure. Il détaille les vérifications, le commit, le push et la
  surveillance de la CI et de la release.
- Ce fichier résume les règles non négociables ; en cas de doute, appliquer le playbook.

## Déploiement automatique

- La livraison est attendue à chaque changement terminé et vérifié. L’agent doit
  **committer et pousser sur `main` sans demander de confirmation**, puis vérifier que
  la CI et la release se sont bien déclenchées.
- Ne pas s’arrêter à des modifications locales et ne pas demander « veux-tu que je
  pousse ? ».
- Un push sur `main` déclenche `.github/workflows/ci.yml`, puis
  `.github/workflows/auto-release.yml` après un CI vert. L’auto-release incrémente la
  version, crée le tag et déclenche `.github/workflows/release.yml`.
- Si la CI échoue, corriger et relancer. Ne jamais pousser un état rouge.
- Si le push est impossible (identifiants, réseau), le signaler clairement et ne pas
  laisser croire que la livraison a eu lieu.

## Version et nommage

- Les commits suivent les Conventional Commits :
  - `feat:` ou `feat(scope):` → version **minor** ;
  - `fix:` ou `fix(scope):` → version **patch**.
- L’auto-release lit les messages de commit entre le dernier tag et `HEAD`. Un seul
  `feat:` dans cette plage suffit à déclencher une version minor.
- Les branches de travail éventuelles sont préfixées `feat/<sujet>` ou `fix/<sujet>`.
  Le déploiement ne part que de `main` : une branche doit être fusionnée ou poussée sur
  `main` pour être livrée.
- Écrire les messages de commit en français.

## Vérifications avant de pousser

- `npm run check`
- `npm test`
- `npm run build`
- `cargo fmt --check`
- `cargo clippy --all-targets --locked -- -D warnings`
- `cargo test --locked`

Ne committer que les fichiers utiles au changement. Les dossiers ignorés
(`node_modules/`, `dist/`, `.preview-tools/`, `.cargo-home/`, `src-tauri/target/`, etc.)
ne doivent pas être ajoutés.

## Après le push

- Vérifier la CI et la release avec `gh run list` / `gh run watch` si `gh` est
  disponible.
- Annoncer le tag publié et la version correspondante.
