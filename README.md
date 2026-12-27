# Sillage

> Finances personnelles sous Linux, sans connexion bancaire.

![Vue d’ensemble de Sillage](captures/dashboard.png)

Sillage est une application de bureau locale pour suivre son budget, ses comptes et son
patrimoine. Un fichier SQLite contient toutes les données ; aucun serveur, aucun compte
bancaire et aucune synchronisation ne sont nécessaires.

## Ce que fait l’application

- **Vue d’ensemble** : budget du mois, patrimoine net, dernières opérations et échéances à venir.
- **Opérations** : dépenses, revenus et transferts internes, avec recherche et filtres par compte,
  catégorie et type. Ajout, modification et suppression.
- **Budgets** : montants prévus par catégorie, dépenses, reste à dépenser, dépassements,
  préparation du mois suivant, reprise du mois précédent.
- **Projection** : patrimoine net à 12 mois dans trois scénarios, hypothèses lisibles et jalons.
- **Patrimoine** : bilan actifs − passifs, historique, répartition des actifs et dettes.
- **Comptes** : comptes bancaires, comptes d’épargne, espèces, provisions et biens, avec solde
  initial, solde actuel calculé et virement interne rapide.
- **Investissements** : enveloppes PEA, assurance vie ou compte-titres, supports, allocation,
  plus-value, performance et versements. Les provisions et acomptes sont suivis à part : ils
  font partie du patrimoine, mais pas des investissements.
- **Crédits** : capital restant dû, mensualités, taux, fin de crédit et échéancier.
- **Catégories** : dépenses et revenus, couleur, usage et budget mensuel. Une catégorie utilisée
  peut être supprimée en réaffectant ses opérations et ses budgets.
- **Réglages** : nom du profil, chemins locaux, export de sauvegarde, rechargement de la
  démonstration ou remise à zéro.

Une démonstration est chargée au premier lancement. Elle peut être remplacée par un espace vierge
depuis les réglages.

## Télécharger

Les versions publiées sont disponibles sur les
[releases GitHub](https://github.com/daedalforge/sillage/releases). Pour Linux x86_64 :
AppImage, paquet Debian, paquet Arch (`sillage-bin`) et archive binaire. Windows et macOS ne sont
pas encore publiés.

## Stack

- **Tauri 2** pour l’application de bureau Linux et les commandes Rust.
- **Svelte 5 + TypeScript + Vite** pour l’interface.
- **SQLite** via `rusqlite`.
- Graphiques SVG faits main, sans bibliothèque de graphiques.

## Lancer l’application

### Prérequis

- Node.js 20.19 ou plus récent.
- Rust 1.94 ou plus récent.
- Les dépendances système de Tauri 2 (WebKitGTK 4.1, GTK 3, libsoup 3, etc.). Sur Debian ou
  Ubuntu, elles sont détaillées dans la documentation officielle de Tauri.

### Développement

```bash
npm install
npm run tauri dev
```

Le serveur Vite écoute sur `http://localhost:1420`. La fenêtre Tauri s’ouvre avec la base de
développement.

Pour travailler uniquement sur l’interface :

```bash
npm run dev
```

### Construire un paquet Linux

```bash
npm run build
npm run tauri build -- --bundles deb
npm run tauri build -- --bundles appimage
npm run tauri build -- --bundles pacman
```

Le paquet Debian est produit dans `src-tauri/target/release/bundle/deb/`. Le binaire seul se
trouve dans `src-tauri/target/release/sillage`. L’AppImage est produite dans
`src-tauri/target/release/bundle/appimage/`.

Pour Arch Linux et Manjaro, la cible `pacman` produit une recette AUR et une archive locale dans
`src-tauri/target/release/bundle/pacman/`. Pour construire le paquet binaire installable :

```bash
cd src-tauri/target/release/bundle/pacman
makepkg --noconfirm
```

Si `makepkg` échoue sur `cp: failed to preserve ownership`, remplacez `cp -a` par
`cp -a --no-preserve=ownership` dans le `PKGBUILD` généré, puis relancez `makepkg`. Ce
`PKGBUILD` est réécrit à chaque build Tauri : reportez la modification dans le `PKGBUILD` que
vous versionnez pour l’AUR.

Le paquet obtenu s’appelle `sillage-bin-<version>-1-x86_64.pkg.tar.zst` et s’installe avec
`sudo pacman -U sillage-bin-<version>-1-x86_64.pkg.tar.zst`. Il fournit `sillage` et entre en
conflit avec un éventuel paquet du même nom. La recette générée utilise les valeurs par défaut
de Tauri pour la licence, l’URL et le mainteneur ; ces champs sont à compléter avant une
publication sur l’AUR. Le format RPM peut être demandé de la même manière avec `--bundles rpm`.

En attendant la publication AUR, le paquet Arch est distribué dans les releases GitHub. Il
s’installe sans AUR avec `sudo pacman -U`.

## Distribuer sur d’autres plateformes

Le code est un projet Tauri et ne contient pas de dépendance Linux dans la couche applicative.
Les paquets Windows et macOS peuvent être produits avec une CI GitHub Actions
(`tauri-apps/tauri-action`) sur des runners Ubuntu, Windows et macOS. Il faudra prévoir un
installeur MSI/NSIS pour Windows et un DMG pour macOS, ainsi qu’une signature de code
(certificat Windows, signature et notarisation Apple) pour une distribution sans avertissement.
Les données restent dans le dossier de données propre à chaque système.

## Données et confidentialité

- Base SQLite : répertoire de données standard de l’application, nommé `sillage.db`. Le chemin
  exact est affiché dans **Réglages**.
- Sauvegardes : `Documents/Sillage/Sauvegardes/`, avec un fichier horodaté
  `sillage-AAAA-MM-JJ-HHMMSS.db`.
- Aucune donnée n’est envoyée sur le réseau. Les valeurs des placements et des biens sont
  saisies manuellement.
- Les opérations modifient les soldes et, lorsque nécessaire, le capital restant dû d’un crédit.
  Les transferts internes ne comptent ni dans les dépenses ni dans les revenus.
- Un compte bancaire conserve son solde initial ; son solde actuel est ce montant augmenté de
  ses opérations. Le solde initial reste modifiable dans la fiche du compte.
- Lors de la première ouverture d’une base existante, le solde initial de chaque compte est
  déduit de son historique afin de conserver son solde actuel.

## Tests et vérifications

```bash
npm test
npm run check
cd src-tauri
cargo test
```

Les tests frontend couvrent le formatage, la lecture des montants, les budgets, les flux, les
échéanciers de crédit et les scénarios de projection. Les tests Rust couvrent le jeu de
démonstration, les soldes initiaux, les crédits, les transferts vers une enveloppe, les budgets,
la réaffectation de catégorie et la sauvegarde.

`svelte-check` ne remonte aucune erreur. Svelte 5 signale encore des avertissements de
dépréciation sur les directives `class:` et `{@const}`, ainsi que des avertissements
d’initialisation locale dans les modales ; ils n’affectent pas le fonctionnement de
l’application.

## Organisation du projet

```text
src/
  App.svelte                 coquille de l’application et montage des modales
  app.css                    styles de l’application
  lib/
    api.ts                   appels Tauri
    domain.ts                calculs et formatage
    store.svelte.ts          état global
    components/              barre latérale, barre haute, modales, graphique, toast
    views/                   dix vues de l’application
src-tauri/
  src/db.rs                  schéma, données de démonstration et mutations SQLite
  src/models.rs              types d’entrée et de sortie
  src/lib.rs                 commandes Tauri et cycle de vie
maquette/                    maquette HTML validée avec ses captures
captures/                    captures de l’application réalisée
```

Le cahier des charges initial reste dans [`PROJET.md`](PROJET.md).

## Captures complémentaires

- [Opérations et filtres](captures/operations.png)
- [Comptes et soldes initiaux](captures/accounts.png)
- [Fiche d’un compte](captures/account-modal.png)
- [Éditeur de budget](captures/budget-modal.png)
- [Réaffectation d’une catégorie](captures/category-reassignment.png)

## Limites connues et suites

- L’import CSV, les règles automatiques et les objectifs d’épargne dédiés sont prévus pour une
  version ultérieure.
- Aucune connexion bancaire ni récupération de cours en temps réel.
- Un compte, un crédit ou une enveloppe encore utilisé par des opérations ne peut pas être
  supprimé. Les catégories, elles, peuvent être supprimées en réaffectant leurs opérations.
- Les budgets sont mensuels ; les reports automatiques entre mois ne sont pas gérés.
