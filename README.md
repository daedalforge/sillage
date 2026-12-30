# Sillage

> Finances personnelles sous Linux, sans connexion bancaire.

![Vue d’ensemble de Sillage](captures/dashboard.png)

Sillage est une application de bureau locale pour suivre son budget, ses comptes, ses courses
et son patrimoine. Un fichier SQLite contient toutes les données ; aucun serveur, aucun compte
bancaire et aucune synchronisation ne sont nécessaires.

## Ce que fait l’application

- **Vue d’ensemble** : budget variable du mois, patrimoine net, dernières opérations et échéances
  à venir.
- **Opérations** : dépenses, revenus et transferts internes, avec recherche et filtres par compte,
  catégorie et type. Ajout, modification et suppression. Import CSV des relevés Société Générale
  avec aperçu, dédoublonnage, libellés nettoyés et catégories reprises de l’historique.
- **Récurrences** : loyer, abonnements, salaire ou versements réguliers, avec un rythme
  hebdomadaire, mensuel, trimestriel ou annuel, une prochaine échéance et une date de fin
  facultative. Les échéances sont confirmées dans la vue avant d’être inscrites dans le journal ;
  une récurrence peut être mise en pause, modifiée ou supprimée sans toucher aux opérations déjà
  enregistrées. Une dépense récurrente peut être marquée comme charge fixe ou dépense variable ;
  dans les deux cas elle est pré-calculée avant le budget variable. Une récurrence peut aussi
  être créée directement depuis une opération déjà saisie : ses champs sont repris et
  l’opération d’origine y est rattachée sans être dupliquée. De même, une opération déjà
  enregistrée à la date d’une échéance est rattachée automatiquement à sa récurrence : elle
  n’est ni proposée une seconde fois ni comptée dans le budget variable, quel que soit le type
  de la récurrence.
- **Budgets** : budget variable par catégorie, dépenses variables, reste à dépenser,
  dépassements, préparation du mois suivant, reprise du mois précédent. Les charges fixes
  récurrentes, les dépenses variables récurrentes, les crédits, l’épargne automatique et les
  provisions sont pré-calculés à partir des récurrences et des crédits pour donner le reste à
  vivre et la marge non affectée. Les dépenses variables récurrentes sont donc déduites avant
  le budget variable et ne sont plus comptées dans les dépenses par catégorie : le budget
  variable ne garde que les dépenses que l’on peut encore ajuster. Les prélèvements sur revenu
  (cotisations sociales, retenue à la source) sont déduits des revenus bruts avant ce calcul :
  ils ne sont ni des charges fixes ni des dépenses variables. Une catégorie utilisée uniquement
  par des remboursements de crédit est une charge fixe : elle ne porte pas de budget variable.
  Le découvert total des comptes bancaires (comptes courants uniquement, hors livrets et
  espèces), calculé sur leur solde disponible provisions exclues au début du mois, avant ses
  premières opérations, est également déduit du reste à vivre ; un solde positif n’augmente
  pas le budget.
  Les anciens budgets, qui mélangeaient charges fixes, dépenses variables récurrentes et
  dépenses variables, sont convertis à l’affichage ; un enregistrement fige la nouvelle
  répartition.
- **Objectifs** : dans les réglages, une cible d’épargne de précaution en mois de dépenses et
  une part des revenus nets à épargner chaque mois, ainsi qu’un objectif d’investissement en
  pourcentage des revenus nets. L’épargne de précaution est réservée avant l’investissement,
  lui-même plafonné par ce qui reste après les charges fixes, les dépenses variables
  récurrentes, le découvert bancaire et les provisions ; le budget variable se répartit avec le
  reste. Pour un mois précis, la vue Budget permet d’ajuster les montants d’épargne et
  d’investissement ; l’application propose une recommandation qui complète d’abord l’épargne de
  précaution, puis l’investissement avec ce qui reste. Les comptes d’épargne disponibles
  mesurent la progression, sans double compte des virements récurrents.
- **Shopping** : quatre vues — **Courses du mois** (vue d’ensemble, à acheter, bon de
  commande), **Menus** (menus de la semaine et recettes), **Stock** (produits, lots et prix,
  journal des mouvements) et **Paramètres** (catégories et unités des courses). Les catégories
  de produits sont **dynamiques** : elles se créent,
  se renomment, changent de couleur et se suppriment (avec réaffectation ou protection si elles
  sont utilisées). Chaque catégorie porte deux flags : autorisée dans les **recettes** et dans
  les **menus**. Les ingrédients proposés pour une recette et les recettes proposées pour un
  menu suivent donc ces flags, et la validation enregistre les mêmes règles. Les lots sont
  suivis par enseigne avec quantité et prix unitaire, valeur du stock et prix moyen. Le prix
  unitaire est conservé avec **toutes ses décimales** (saisie, affichage, adaptation du bon de
  commande) ; seuls les coûts et totaux calculés restent arrondis au centime. Le besoin d’un
  produit est calculé uniquement à partir des ingrédients des repas prévus dans les menus.
  Le statut signale une rupture, un besoin à acheter ou un stock suffisant.
  Le plan du mois déduit le stock des ingrédients des repas prévus pour le mois, retient le
  prix le plus bas connu par enseigne et le compare au budget courses. Les menus
  hebdomadaires reposent sur des recettes maison :
  l’application calcule les ingrédients manquants, indique quoi acheter et où au meilleur prix,
  puis vérifie si le plan d’achats couvre déjà ces besoins. Produits, lots, recettes et menus
  sont modifiables, avec plusieurs semaines de menus possibles. Une fiche produit peut aussi
  citer une fiche **CIQUAL 2025** (Anses) embarquée et sa contenance nette ; les recettes
  affichent alors l’énergie, les protéines, les glucides et les lipides par portion. La fiche
  produit détaille aussi les fibres, le sel, le calcium, le fer, le magnésium, le potassium et
  les vitamines C, E et D. Une petite pastille sur la liste des produits signale qu’une fiche
  nutritionnelle est associée. Une recherche **OpenFoodFacts** se fait uniquement à la demande
  et son résultat est conservé dans la même table locale. Le **bon de commande
  hebdomadaire** calcule les ingrédients des repas prévus sur exactement 7 jours à
  partir d’une date de début (aujourd’hui par défaut, semaine glissante), puis regroupe les
  achats par enseigne dans un seul document. Avant validation, ses lignes sont modifiables
  enseigne par enseigne : suppression, ajout d’une ligne, quantité à commander et prix
  unitaire. Ces adaptations sont effacées une fois le bon validé.
  Avant validation, le bon peut être copié ou **exporté au format PDF, image PNG ou
  texte** dans un fichier lisible sur téléphone (dossier des téléchargements, sans
  écraser un export existant). L’export ne valide rien : les adaptations restent
  modifiables dans l’application.
  Le stock fonctionne comme un **journal d’événements append-only** : un achat, un repas validé,
  une consommation, une perte, un inventaire ou une mise à zéro crée un événement par produit.
  La quantité d’un lot est toujours la somme de ses événements ; une annulation ajoute une
  écriture inverse au lieu de supprimer l’historique. Un repas se valide avec ses portions
  réellement consommées (par repas ou pour la journée) et déduit les ingrédients par DLC la plus
  proche, sans jamais rendre un stock négatif. Un lot peut être jeté en totalité depuis sa ligne,
  et le stock d’un produit peut être mis à zéro. La validation d’un bon de commande enregistre un
  achat par ligne chiffrée et une dépense par enseigne, au montant remisé, classée dans la
  catégorie « Shopping » et débitée du compte choisi pour le bon. Le compte débité par défaut se
  règle dans **Shopping → Paramètres** ; chaque bon peut en choisir un autre avant sa validation.
- **Projection** : patrimoine net à 12 mois dans trois scénarios, hypothèses lisibles et jalons.
- **Patrimoine** : bilan placements + biens − passifs, historique, répartition du patrimoine et
  dettes. Les comptes et les provisions en sont exclus : ce sont des éléments de trésorerie.
- **Comptes** : comptes bancaires, comptes d’épargne, espèces, biens et provisions, avec solde
  initial, solde actuel calculé, mouvement et solde du jour, et virement interne rapide. Une
  provision est une somme réservée sur un compte : le compte affiche son solde bancaire et son
  disponible, qui exclut les provisions. Un compte courant, un livret ou un compte d’espèces
  peut être marqué comme compte par défaut depuis la liste des comptes : il est alors proposé
  en premier dans les opérations, les récurrences, les imports et les provisions. Le **solde du
  jour** suit le disponible à cette date : les provisions sont déduites à hauteur des montants
  déjà mis de côté, sans tenir compte des affectations futures. Les comptes et les provisions
  forment la trésorerie : ils ne comptent pas dans le patrimoine net. Seuls les placements, les
  biens et les crédits composent le patrimoine.
- **Investissements** : enveloppes PEA, assurance vie ou compte-titres, supports, allocation,
  plus-value, performance et versements. Les provisions et acomptes ne sont pas des placements :
  ils sont réservés sur un compte et restent de la trésorerie : ils ne comptent ni comme
  investissements ni dans le patrimoine.
- **Crédits** : capital restant dû, mensualités, taux, fin de crédit et échéancier.
- **Catégories** : dépenses et revenus, couleur, usage et budget variable. Une catégorie de
  dépense peut être marquée comme prélèvement sur revenu pour être déduite du brut plutôt que
  budgétée. Une catégorie utilisée peut être supprimée en réaffectant ses opérations et ses
  budgets.
- **Réglages** : nom du profil, objectifs d’épargne et d’investissement, chemins locaux, export
  de sauvegarde, rechargement de la démonstration ou remise à zéro.
- **Mises à jour** : Sillage vérifie les nouvelles versions sur GitHub Releases. Si une mise à
  jour est disponible, un bandeau propose de l’installer directement pour l’AppImage ou d’ouvrir
  la release GitHub pour les paquets système. Une section **Mises à jour** dans les réglages
  permet aussi une vérification manuelle.

Une démonstration est chargée au premier lancement. Elle peut être remplacée par un espace vierge
depuis les réglages.

## Télécharger

Les versions publiées sont disponibles sur les
[releases GitHub](https://github.com/daedalforge/sillage/releases). Pour Linux x86_64 :
AppImage, paquet Debian, paquet Arch (`sillage-bin`) et archive binaire.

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

## Importer un relevé Société Générale

Dans l’espace client SG, ouvrez le compte, puis utilisez « Télécharger » / « Exporter mes
opérations » au format CSV (l’export porte généralement sur les six derniers mois). Dans
Sillage, ouvrez **Opérations**, cliquez sur **Importer un relevé**, puis choisissez le fichier.
Le compte cible est proposé d’après les opérations déjà présentes dans l’application ; vous
pouvez le changer à tout moment.

L’import lit le fichier localement, affiche un aperçu et ignore les opérations déjà importées.
Les lignes qui correspondent à des opérations déjà saisies sont signalées comme « Déjà
présentes » et décochées par défaut : même date et même montant, date proche avec un libellé
reconnaissable, ou rapprochement de plusieurs écritures (un salaire viré net éclaté en
plusieurs lignes, par exemple). Les contreparties de virements internes déjà saisis sont aussi
reconnues par leur montant, leur date proche et le compte concerné. Ce rapprochement est
indicatif : vérifiez l’aperçu avant de valider, et cochez une ligne si vous voulez l’importer
malgré tout. Les libellés sont nettoyés
pour ne conserver que le commerçant ou le tiers, sans numéro de carte, date ni référence
bancaire. Les libellés déjà connus reprennent automatiquement leur catégorie ; les autres
utilisent la catégorie par défaut choisie dans la fenêtre, et chaque ligne reste modifiable
dans l’aperçu. Les montants positifs deviennent des revenus et les montants négatifs des
dépenses. Les virements internes restent à convertir manuellement. L’option **Conserver le
solde actuel du compte** ajuste le solde initial pour que le solde affiché ne bouge pas. Rien
n’est envoyé sur Internet : le CSV est lu par l’application.

Le lecteur reconnaît le CSV Société Générale actuel (`Date de l’opération`, `Libellé`,
`Détail de l’écriture`, `Montant de l’opération`, `Devise`) et, de façon plus générale, les CSV
qui contiennent une date, un libellé et un montant (ou des colonnes Débit/Crédit). Les formats
OFX et QIF ne sont pas encore pris en charge.

## Données et confidentialité

- Base SQLite : répertoire de données standard de l’application, nommé `sillage.db`. Le chemin
  exact est affiché dans **Réglages**.
- Sauvegardes : `Documents/Sillage/Sauvegardes/`, avec un fichier horodaté
  `sillage-AAAA-MM-JJ-HHMMSS.db`.
- Les données financières restent locales. L’application consulte GitHub Releases au démarrage
  (et à la demande dans les réglages) pour savoir si une mise à jour est disponible ; aucune
  donnée financière n’est envoyée. Les valeurs des placements et des biens sont saisies
  manuellement.
- Les valeurs nutritionnelles viennent de la table **Ciqual 2025** de l’Anses (Licence Ouverte
  Etalab 2.0, attribution obligatoire), embarquée dans l’application, et, sur demande explicite,
  d’**OpenFoodFacts** (base sous ODbL). Une recherche OpenFoodFacts est la seule requête réseau
  déclenchée par une action de saisie ; son résultat est conservé dans la base SQLite locale.
- L’import d’un relevé lit le fichier CSV sur l’ordinateur ; aucune donnée n’est envoyée sur
  Internet.
- Les opérations modifient les soldes et, lorsque nécessaire, le capital restant dû d’un crédit.
  Les transferts internes ne comptent ni dans les dépenses ni dans les revenus.
- Une récurrence décrit une opération qui revient. Ses échéances arrivent dans **Récurrences**
  pour confirmation : rien n’est inscrit automatiquement, les soldes et le budget ne bougent
  qu’au moment où vous enregistrez l’échéance. Les anciennes opérations marquées comme
  récurrentes sont reprises en récurrences mensuelles à la première ouverture de la base.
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
échéanciers de crédit, les récurrences, les scénarios de projection et l’import des relevés
bancaires. Les tests Rust couvrent le jeu de démonstration, les soldes initiaux, les crédits,
les transferts vers une enveloppe, les budgets, les récurrences, l’import, la réaffectation de
catégorie et la sauvegarde.

`svelte-check` ne remonte aucune erreur. Svelte 5 signale encore des avertissements de
dépréciation sur les directives `class:` et `{@const}`, ainsi que des avertissements
d’initialisation locale dans les modales ; ils n’affectent pas le fonctionnement de
l’application.

## Intégration continue et releases

La CI GitHub Actions s’exécute sur chaque push sur `main`, sur les pull requests et à la demande.
Elle lance les vérifications frontend et Rust : formatage, lints, tests et build.

Quand la CI réussit sur `main`, le workflow **Auto release** examine les commits depuis le
dernier tag :

- un commit préfixé `feat:` ou `feat(scope):` déclenche une version **mineure** ;
- tout autre commit (`fix:`, `docs:`, `ci:`, `chore:`…) déclenche une version **patch** par
  défaut, afin que chaque push sur `main` soit déployé ;
- un push sans nouveau commit depuis le dernier tag ne déclenche rien.

Le workflow met à jour la version dans les manifests et les locks, crée le commit
`chore(release): vX.Y.Z` et le tag `vX.Y.Z`, puis déclenche le workflow de release qui construit
et publie la version. Un tag `v*` poussé manuellement déclenche aussi ce workflow de release.

Pour déclencher une release automatique, les commits doivent donc commencer par `feat:` ou
`fix:`.

## Organisation du projet

```text
src/
  App.svelte                 coquille de l’application et montage des modales
  app.css                    styles de l’application
  lib/
    api.ts                   appels Tauri
    bankImport.ts            lecture des relevés bancaires
    domain.ts                calculs et formatage
    store.svelte.ts          état global
    components/              barre latérale, barre haute, modales, graphique, toast
    views/                   douze vues de l’application
src-tauri/
  src/db.rs                  schéma, données de démonstration et mutations SQLite
  src/models.rs              types d’entrée et de sortie
  src/lib.rs                 commandes Tauri et cycle de vie
scripts/
  bump-version.mjs           mise à jour automatique des versions
.github/workflows/           CI, release et publication automatique
maquette/                    maquette HTML validée avec ses captures
captures/                    captures de l’application réalisée
```

Le cahier des charges initial reste dans [`PROJET.md`](PROJET.md).

## Captures complémentaires

- [Opérations et filtres](captures/operations.png)
- [Récurrences et échéances à confirmer](captures/recurrences.png)
- [Comptes et soldes initiaux](captures/accounts.png)
- [Fiche d’un compte](captures/account-modal.png)
- [Éditeur de budget](captures/budget-modal.png)
- [Réaffectation d’une catégorie](captures/category-reassignment.png)
- [Shopping : plan du mois](captures/shopping.png)
- [Shopping : menus et recettes](captures/shopping-menus.png)
- [Shopping : plan d’achats](captures/shopping-plan.png)
- [Shopping : détail d’une recette](captures/shopping-recipe.png)

## Limites connues et suites

- L’import CSV prend en charge le relevé Société Générale et les CSV simples ; les formats OFX
  et QIF, les règles d’auto-catégorisation configurables et les objectifs d’épargne dédiés à un
  projet précis sont prévus pour une version ultérieure.
- Aucune connexion bancaire ni récupération de cours en temps réel.
- Les échéances récurrentes sont confirmées manuellement ; aucune opération n’est inscrite sans
  votre validation.
- Un compte, un crédit ou une enveloppe encore utilisé par des opérations ne peut pas être
  supprimé. Les catégories, elles, peuvent être supprimées en réaffectant leurs opérations.
- Les budgets variables sont mensuels ; les reports automatiques entre mois ne sont pas gérés.
- Les charges fixes annuelles ou trimestrielles ne sont pas encore lissées et un mois non
  enregistré suit les récurrences actuelles.
- Le stock Shopping n’est pas connecté à un code-barres, à une enseigne ou à une caisse : aucun
  prix n’est synchronisé et les prix retenus sont ceux des lots enregistrés. Toute quantité
  passe par un événement (achat, repas, consommation, perte, inventaire, mise à zéro), ce qui
  interdit une correction silencieuse. Lorsqu’un bon de commande contient des lignes sans prix
  connu, ces lignes ne sont pas réceptionnées tant qu’un prix n’a pas été renseigné.
- Les valeurs nutritionnelles sont des estimations pour 100 g/ml, calculées sur les ingrédients
  crus et sans perte de cuisson ; la conversion volume/poids des liquides est approximée. Les
  fiches OpenFoodFacts étant collaboratives, une valeur récupérée doit être vérifiée avant usage.
