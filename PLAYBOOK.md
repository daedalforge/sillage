# Sillage — playbook de livraison

Ce document est la procédure de référence pour toute modification du projet.
**Il doit être lu avant d’agir**, conformément à `AGENTS.md`.

## 1. Principe

- Chaque changement terminé et vérifié est livré : commit puis push sur `main`, sans
  demander de confirmation.
- Un push sur `main` déclenche la CI, puis l’auto-release, puis la release GitHub.
- Ne jamais s’arrêter à un état local et ne jamais pousser un CI rouge.
- Le déploiement n’est terminé que lorsque la release GitHub est publiée. Tant que la
  release n’est pas verte, annoncer précisément l’état, pas « c’est déployé ».

## 2. Préparation

```bash
git status -sb
git branch --show-current
git fetch origin --tags
```

- Vérifier que les modifications à livrer sont bien celles attendues.
- Travailler sur `main` ou fusionner la branche de travail dans `main` avant de livrer.
- Branches de travail : `feat/<sujet>` ou `fix/<sujet>`.
- Vérifier l’authentification GitHub avec `gh auth status`.
- Sur ce poste, si un push échoue avec une erreur de permissions SSH
  (`/etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf`), le dépôt local est déjà configuré
  avec `git config core.sshCommand "ssh -F /dev/null"`. Sinon, utiliser :

```bash
GIT_SSH_COMMAND='ssh -F /dev/null' git push origin main
```

## 3. Vérifications locales obligatoires

```bash
npm run check
npm test
npm run build
cd src-tauri
CARGO_HOME="$PWD/../.cargo-home" cargo fmt --check
CARGO_HOME="$PWD/../.cargo-home" cargo clippy --all-targets --locked -- -D warnings
CARGO_HOME="$PWD/../.cargo-home" cargo test --locked
cd ..
```

- Toutes les commandes doivent passer avant le commit.
- Ne committer que les fichiers utiles. Ne jamais ajouter `node_modules/`, `dist/`,
  `.preview-tools/`, `.cargo-home/`, `src-tauri/target/` ni d’autres dossiers ignorés.

## 4. Commit et version

Les commits sont rédigés en français et suivent les Conventional Commits :

| Préfixe | Effet sur la version |
| --- | --- |
| `feat:` ou `feat(scope):` | minor |
| `fix:` ou `fix(scope):` | patch |
| autre préfixe, sans `feat:` ni `fix:` dans la plage | patch par défaut |

Exemples :

```bash
git add <fichiers>
git commit -m "feat(budget): clarifier les prélèvements sur revenu"
git commit -m "fix(operations): masquer la création de récurrence si déjà récurrent"
```

L’auto-release analyse les messages de commit entre le dernier tag et `HEAD`.
Le nom de branche ne sert pas à calculer la version, mais les branches de travail
doivent quand même être préfixées `feat/` ou `fix/`.

## 5. Push

```bash
git push origin main
```

Le push est le déclencheur du déploiement. Ne pas demander de confirmation à
l’utilisateur.

## 6. Surveillance de la CI et de la release

```bash
gh run list --limit 5
gh run watch <id-du-run> --exit-status --interval 10
```

1. Attendre la fin de **CI**. Si elle est rouge : corriger, relancer les vérifications,
   pousser un nouveau commit de correction et recommencer. Ne pas forcer le push sur
   `main`.
2. Une fois la CI verte, l’**Auto release** démarre. Elle incrémente la version,
   pousse un commit `chore(release): vX.Y.Z` et le tag correspondant.
3. Attendre la fin du workflow **Release** sur ce tag.
4. Vérifier la publication :

```bash
git fetch origin --tags
git pull --ff-only origin main
git tag --sort=-v:refname | head -1
gh release view vX.Y.Z --json tagName,name,isDraft,publishedAt,url,assets
```

La release doit contenir l’AppImage, le paquet `.deb`, leurs signatures et
`latest.json`.

## 7. Définition de « livré »

La livraison est terminée lorsque :

- la CI est verte ;
- l’Auto release est verte et le tag `vX.Y.Z` existe ;
- le workflow Release est vert ;
- la release GitHub est publiée avec ses paquets ;
- `main` local est synchronisé avec `origin/main`.

Annoncer ensuite la version, le tag et l’URL de la release.
