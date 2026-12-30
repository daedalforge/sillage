# Sillage — cadrage du projet

> Finances personnelles sous Linux, sans connexion bancaire.
> **État : la v1 est implémentée (v0.37.1).** Voir [`README.md`](README.md) pour la lancer,
> la tester et construire les paquets. Les captures de l’application réalisée sont dans
> [`captures/`](captures/).
> La maquette interactive se trouve dans [`maquette/index.html`](maquette/index.html).
> C’est un prototype HTML cliquable, avec des données fictives et sans enregistrement.

## 1. L’intention

**Sillage** est une application de bureau locale pour suivre son budget et son patrimoine sans
complexité. Elle doit répondre en quelques secondes à trois questions :

1. Combien il me reste à dépenser ce mois-ci ?
2. Où part mon argent ?
3. Combien vaut ce que je possède, et où cela m’emmène-t-il ?

Le nom est une proposition : il évoque la trace laissée derrière soi, donc la trajectoire
financière. Il peut être changé avant le développement.

### Principes directeurs

- **Local d’abord** : les données restent dans un fichier SQLite sur l’ordinateur.
  Aucun compte bancaire n’est connecté en v1, aucun serveur n’est nécessaire.
- **Une réponse avant des réglages** : la vue d’ensemble montre le budget et le patrimoine
  sans avoir à ouvrir cinq écrans.
- **Le budget pilote, le patrimoine suit** : une opération alimente le budget, les comptes,
  la projection et, quand c’est pertinent, un crédit.
- **Simple à saisir** : catégories plates, libellés en français, formules claires.
- **Pas de jargon** : « Reste à dépenser », « plus-value », « capital restant dû »,
  pas de termes comptables inutiles.

## 2. Périmètre de la v1

### Opérations

- Dépenses, revenus et transferts internes.
- Champs : date, libellé, montant, catégorie, compte, note, caractère récurrent.
- Récurrences : rythme hebdomadaire, mensuel, trimestriel ou annuel, prochaine échéance et date
  de fin facultative. Les échéances sont confirmées avant d’être inscrites dans le journal ; une
  récurrence se met en pause ou s’arrête sans supprimer les opérations passées. Elle peut aussi
  être créée depuis une opération existante, dont les champs sont repris et qui y est rattachée.
- Recherche et filtres par compte, catégorie et type.
- Ajout, modification et suppression ; les transferts ne comptent ni dans les dépenses
  ni dans les revenus.
- Saisie manuelle et import CSV des relevés Société Générale (aperçu, dédoublonnage,
  catégories par défaut). Les règles automatiques et les autres formats d’import viendront après.

### Catégories

- Deux familles séparées : dépenses et revenus.
- Nom, couleur, budget variable mensuel optionnel pour les dépenses, comptage des opérations.
- Si une catégorie utilisée est supprimée, ses opérations doivent être réaffectées.

### Budgets

- Budget variable mensuel par catégorie de dépense. Les charges fixes récurrentes, les dépenses
  variables récurrentes, les crédits et les virements récurrents vers l’épargne sont
  pré-calculés à part.
- Vue du mois : revenus de référence, charges fixes, dépenses variables récurrentes, épargne,
  investissement, provisions et découvert bancaire de début de mois, reste à vivre, budget
  variable, marge non affectée, dépenses variables, restant et dépassements.
- Les prélèvements sur revenu (cotisations sociales, retenue à la source) sont déduits des
  revenus bruts avant le reste à vivre : ils ne sont ni des charges fixes ni des dépenses
  variables.
- Le solde disponible total des comptes bancaires (comptes courants uniquement, hors livrets et
  espèces), provisions exclues, est observé avant les premières opérations du mois. S’il est
  négatif, le découvert est déduit du reste à vivre avant les objectifs et le budget variable ;
  un solde positif n’est pas ajouté.
- Une catégorie utilisée uniquement par des remboursements de crédit est une charge fixe : elle
  ne porte pas de budget variable. Une catégorie mixte (crédit et dépenses courantes) reste
  budgétable.
- Reprise du budget du mois précédent ou d’un modèle.
- Préparation du mois suivant.
- Les récurrences de dépense peuvent être marquées comme charges fixes ou dépenses variables.
  Dans les deux cas, elles sont déduites du reste à vivre avant le budget variable ; seules
  les dépenses variables non récurrentes ou déjà enregistrées restent à budgéter par catégorie.
- Les budgets existants sont convertis à l’affichage : les charges fixes et les dépenses
  variables récurrentes sont déduites des anciens montants, puis le prochain enregistrement
  fige le budget variable.
- Les transferts vers l’épargne et les remboursements de crédit sont traités explicitement
  pour ne pas fausser le reste à dépenser.
- Objectifs réglables : cible d’épargne de précaution en mois de dépenses, part mensuelle des
  revenus nets à épargner, et part des revenus nets à investir chaque mois. L’épargne de
  précaution passe avant l’investissement, lui-même plafonné par ce qui reste après les charges
  fixes, les dépenses variables récurrentes, le découvert bancaire et les provisions ; le budget
  variable se répartit ensuite. Chaque mois, les montants d’épargne et d’investissement peuvent
  être ajustés ; l’application recommande d’abord l’épargne de précaution, puis l’investissement
  avec le disponible restant.

### Comptes, trésorerie et patrimoine

- Comptes courants, livrets, espèces, comptes d’investissement, biens (par exemple une voiture).
- Provisions et acomptes : sommes mises de côté pour une dépense future (impôt, travaux,
  réserve d'entretien). Ce sont des réserves autonomes, hors des comptes : un virement depuis un
  compte les finance et retire le montant du solde de ce compte. Elles font partie de la
  trésorerie mais ne comptent ni dans les actifs ni dans le patrimoine net.
- La trésorerie regroupe les comptes courants, livrets, espèces et provisions hors comptes.
  Elle est suivie à part ; le disponible correspond aux soldes des comptes. Elle n’entre pas
  dans le patrimoine.
- Solde à aujourd’hui, solde projeté et variation sur le mois.
- Compte par défaut choisi dans la liste des comptes, proposé à la saisie des opérations,
  récurrences et imports.
- **Patrimoine net = placements + biens − passifs**, visible sur la vue d’ensemble et la vue
  Patrimoine.
- Les crédits sont des passifs, avec leur propre vue et leur propre suivi.

### Crédits

- Crédit auto, crédit ordinateur, prêt personnel, et tout autre crédit ajouté par l’utilisateur.
- Capital initial, capital restant dû, taux, mensualité, date de fin, prêteur.
- Échéancier simple pour suivre la part de capital remboursée et la date de fin.
- Le paiement de crédit apparaît dans le budget ; les intérêts sont une dépense,
  le capital rembourse une dette.
- Plusieurs crédits peuvent cohabiter ; le total des mensualités est visible.

### Investissements

- Enveloppes : PEA, assurance vie, compte-titres, et autres enveloppes ajoutées manuellement.
- Pour chaque enveloppe : établissement, valeur actuelle, versements cumulés, plus-value,
  performance, supports et leur allocation.
- Mise à jour manuelle de la valeur et ajout de versements.
- Le PEA est suivi avec ses supports (ETF, actions, liquidités) ; l’assurance vie avec
  ses supports (fonds en euros, ETF, SCPI…). Les cours ne sont pas récupérés en direct.

### Shopping et menus

- Produits du quotidien en quatre familles : alimentation, hygiène, maison et chat. Les
  produits de la famille chat ne peuvent pas être utilisés dans les recettes.
- Lots par enseigne : chaque lot porte une quantité, un prix unitaire et une date d’achat.
  Le stock, la valeur du stock et le prix moyen d’un produit sont calculés à partir des lots.
- Le besoin d’un produit est calculé à partir des ingrédients des recettes des repas prévus
  (statut « à venir ») dans les menus : le besoin du mois retire le stock et arrondit au
  dixième supérieur. Il n’y a ni consommation ni seuil saisis. Le statut d’un produit est
  « rupture » à stock nul, « à acheter » quand il manque pour les repas prévus, et « stock
  suffisant » sinon.
- Plan d’achats mensuel : meilleur prix unitaire connu par enseigne, budget courses, lignes
  incluses ou exclues et quantités ajustables. Les achats sont regroupés par enseigne.
- Recettes maison avec ingrédients, portions et coût par portion. Les menus se planifient par
  semaine, matin, midi et soir.
- Valeurs nutritionnelles : une fiche produit peut référencer un aliment Ciqual 2025 (Anses,
  table embarquée) ou, à la demande, un produit OpenFoodFacts mis en cache dans la même table
  locale. Avec la contenance nette d’une unité, l’application calcule l’énergie, les protéines,
  les glucides et les lipides par unité et par portion de recette. La fiche produit détaille
  aussi les fibres, le sel, le calcium, le fer, le magnésium, le potassium et les vitamines C,
  E et D ; un repère visuel signale les produits associés dans la liste.
- Pour un menu, l’application calcule les ingrédients manquants par rapport au stock, indique
  quoi acheter et où au meilleur prix, puis vérifie si le plan d’achats du mois couvre déjà ces
  besoins.
- Le stock est un journal d’événements : achat, repas validé, consommation, perte, inventaire,
  mise à zéro et annulation par compensation. La quantité d’un lot est la somme de ses
  événements. Un repas se valide avec ses portions réelles et les ingrédients sont déduits par
  DLC la plus proche. Un lot peut être jeté en totalité et un produit mis à zéro.
- Le bon de commande hebdomadaire couvre 7 jours glissants, à partir des ingrédients des repas
  prévus sur la période, et regroupe les besoins par enseigne. Sa validation crée un achat
  événementiel par ligne chiffrée ainsi qu’une dépense par enseigne, au montant remisé, dans la
  catégorie « Shopping » et sur le compte choisi pour le bon (compte par défaut réglable dans
  Shopping → Paramètres). Avant validation, ses lignes sont modifiables par
  enseigne : suppression, ajout, quantité à commander et prix unitaire ; les adaptations
  sont effacées après la validation. Le bon peut être copié ou exporté avant validation en
  PDF, image PNG ou texte, dans un fichier lisible sur téléphone.
- Produits, lots, recettes et menus sont modifiables et conservés dans la base locale.

### Projection

- Horizon 12 mois en v1, avec trois scénarios : prudent, réaliste, volontariste.
- Hypothèses lisibles : épargne mensuelle, rendement annuel, remboursement du capital des crédits.
- Courbe de patrimoine net projeté et détail de ce qui compose la progression.
- Jalons utiles : passage d’un seuil, fin d’un crédit, changement de capacité d’épargne.
- La projection s’appuie sur les budgets et les crédits saisis, pas sur des promesses de rendement.

### Données et sauvegarde

- Stockage SQLite local.
- Sauvegarde et export des données dans la v1 pour ne jamais dépendre d’un service extérieur.
- Les données financières restent locales ; l’application consulte GitHub Releases pour savoir
  si une mise à jour est disponible.
- Les recherches nutritionnelles OpenFoodFacts sont explicites, à la demande, puis mises en
  cache localement ; la table Ciqual 2025 est embarquée dans l’application.

## 3. Hors périmètre v1

- Agrégation bancaire automatique (DSP2, ouvertures de session, scraping).
- Synchronisation cloud, application mobile, multi-utilisateur.
- Cours de bourse en temps réel, passage d’ordres, fiscalité et déclaration.
- Objectifs d’épargne dédiés à un projet précis (la cible de précaution et l’objectif
  d’investissement mensuel sont gérés dans les budgets et les réglages).
- Règles d’auto-catégorisation, import d’autres formats bancaires, budgets annuels à reports complexes.
- Report automatique des montants non dépensés d’un mois sur l’autre : les budgets v1 restent mensuels et simples.

Ces éléments peuvent devenir des versions suivantes sans changer le modèle de données de base.

## 4. Maquette : les vues proposées

| Vue | Rôle principal |
| --- | --- |
| Vue d’ensemble | Budget variable du mois et patrimoine net en un regard, dernières opérations, échéances à venir. |
| Opérations | Le journal complet des mouvements, avec recherche et filtres. |
| Budgets | Le budget variable du mois, les charges fixes, le reste à vivre, les dépassements, le mois suivant. |
| Projection | Le patrimoine net dans 12 mois, les hypothèses et les jalons. |
| Patrimoine | Le bilan placements + biens − passifs, la composition du patrimoine, la trésorerie hors patrimoine et les dettes. |
| Comptes | Tous les comptes, provisions, placements et biens, leur valeur, un virement interne rapide. |
| Investissements | PEA et assurance vie, valeurs, versements, performance et supports. |
| Crédits | Capital restant dû, mensualités, taux, fin de chaque crédit. |
| Shopping | Le stock, les lots par enseigne, les menus, les recettes et les courses du mois. |
| Catégories | Les catégories de dépenses et de revenus, leurs budgets et leur usage. |

Les captures de la maquette sont dans [`maquette/captures/`](maquette/captures/).
Maquette de validation du panneau Épargne et investissement (budget fixé, recommandation sur les
seuls objectifs) : [`maquette/epargne-investissement.html`](maquette/epargne-investissement.html).
La section Shopping (stock, lots par enseigne, menus, recettes et prévision des achats du mois)
est implémentée ; sa maquette de référence reste disponible :
[`maquette/shopping.html`](maquette/shopping.html).

## 5. Direction technique recommandée

- **Tauri 2** : application de bureau Linux légère, fenêtre native, binaire autonome.
- **Svelte 5 + TypeScript + Vite** pour l’interface, avec les tokens visuels de la maquette.
- **SQLite** via une couche Rust (`rusqlite`) et des commandes Tauri explicites.
- Graphiques en SVG fait main : pas de librairie de graphiques lourde, contrôle total du rendu.
- Données dans le répertoire de données standard de l’utilisateur.
- Distribution : `.deb` et AppImage via le bundle Tauri.
- Vérifications : tests des calculs de budget, de patrimoine, d’échéancier et de projection.

Alternative : GTK4 / Libadwaita en Python. Plus natif visuellement, mais moins adapté
à cette maquette riche et à l’itération rapide. Tauri est recommandé pour démarrer.

## 6. Ce qui reste à valider

1. Le nom et la direction visuelle (typographie, palette, rail de navigation).
2. Le périmètre v1, en particulier le suivi des supports pour le PEA et l’assurance vie.
3. La pile technique Tauri + Svelte + SQLite.
4. Les vues et leur hiérarchie : faut-il un écran Séparé pour les objectifs d’épargne
   ou pour l’import CSV dès la v1 ?
