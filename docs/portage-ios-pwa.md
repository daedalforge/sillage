# Sillage — portage iOS en PWA

> Étude de faisabilité et cadrage. Rien n’est encore implémenté : ce document fixe la
> direction technique et la solution d’accès sécurisé à la base locale.

## 1. Verdict

Le portage en PWA est **faisable** et c’est la seule voie réaliste depuis un poste Linux :
Tauri 2 sait produire une application iOS, mais la compilation exige macOS, Xcode et un
compte Apple Developer. Une PWA s’installe sur l’iPhone depuis Safari, sans Mac et sans
App Store.

L’interface Svelte est déjà responsive (points de rupture à 940, 700 et 480 px, navigation
horizontale sur petit écran). Le vrai verrou n’est pas l’UI : c’est l’accès à SQLite, qui
reste sur le poste. La PWA n’a pas de base locale à elle et ne doit pas en avoir.

Principe directeur retenu :

- **Le fichier SQLite reste sur le poste, un seul écrivain : l’application de bureau.**
- L’iPhone est un **client** de la même API, pas un second propriétaire de la base.
- **Le fichier de base n’est jamais exposé** (ni partage SMB/WebDAV, ni URL de
  téléchargement, ni SQL brut par HTTP).
- Pas de cloud tiers, pas de port ouvert sur la box, pas de nom de domaine public.

## 2. Ce que permet réellement une PWA iOS

| Capacité | Disponible ? |
| --- | --- |
| Installation sur l’écran d’accueil (Safari → Partager → Sur l’écran d’accueil) | Oui, HTTPS obligatoire, installation manuelle (pas de prompt d’installation) |
| Plein écran, thème, safe areas | Oui (manifest + `viewport-fit=cover`) |
| Coquille hors-ligne (HTML/JS/CSS) | Oui, via service worker |
| Écritures hors-ligne et synchronisation différée | Techniquement possible, mais projet à part (journal d’opérations, résolution de conflits, identifiants clients) — **hors première étape** |
| Notifications push | Oui depuis iOS 16.4 pour une PWA installée — inutile ici |
| Tâches de fond / sync en arrière-plan | Non |
| Accès direct au fichier SQLite du poste depuis Safari | Non, et ce ne serait pas souhaitable |
| Mises à jour Tauri (`plugin-updater`, `relaunch`) | Non : remplacées par le service worker |
| Export/restauration de sauvegarde | Possible par HTTP (téléchargement dans Fichiers / sélecteur de fichier), UX différente |

Conséquence de cadrage : en première version, la PWA **fonctionne uniquement quand le
serveur local est joignable**. C’est cohérent avec l’esprit « la vérité est sur le poste ».

## 3. Accès sécurisé à la base locale — Tailscale Serve

### 3.1 Architecture

```
iPhone (PWA installée sur l'écran d'accueil)
  │  HTTPS  +  jeton d'appareil
  ▼
Tailscale (WireGuard, VPN) ──── internet / LAN ────┐
                                                   ▼
                        poste Linux : tailscaled
                          https://sillage.<tailnet>.ts.net
                            │ TLS (certificat Tailscale), en-têtes d'identité
                            ▼
                        127.0.0.1:PORT
                          serveur HTTP embarqué dans Sillage (Rust)
                            ├── /            → fichiers de la PWA
                            └── /api/...     → mêmes fonctions Rust que les commandes Tauri
                                                  │
                                                  ▼
                                       SQLite (Mutex, écrivain unique)
```

- Un **serveur HTTP embarqué dans le process Tauri** (axum ou équivalent), lié à
  `127.0.0.1` uniquement.
- `tailscale serve --bg --https=443 http://127.0.0.1:PORT` publie ce service **dans le
  tailnet**, pas sur Internet. `tailscale funnel` (exposition publique) est à éviter.
- Tailscale fournit un **certificat TLS valide** pour `*.ts.net` (MagicDNS + activate
  « HTTPS Certificates » dans la console d’administration), donc la PWA est installable.
- WireGuard chiffre le transport, **aucun port n’est ouvert** sur la box, aucune IP
  publique n’est nécessaire.
- Le poste doit être allumé et éveillé. Sinon la PWA affiche « serveur local
  injoignable ».

### 3.2 Authentification

Deux couches complémentaires :

1. **Identité Tailscale.** Tailscale Serve ajoute `Tailscale-User-Login` (et
   `Tailscale-User-Name`, etc.) aux requêtes proxifiées et **retire toute copie fournie par
   le client**. Le serveur vérifie que le login correspond au propriétaire déclaré dans les
   réglages. Les appareils « tagged » ne reçoivent pas ces en-têtes : ils sont refusés.
   Les ACL du tailnet limitent en plus l’accès au service.
2. **Jeton d’appareil (appairage).** Comme le serveur écoute en loopback, un processus
   local ou un autre utilisateur du poste pourrait falsifier l’en-tête d’identité. On ajoute
   donc un jeton aléatoire de 256 bits, émis une seule fois par l’application de bureau
   (Réglages → Accès iPhone, code d’appairage à durée courte), stocké sur l’iPhone et
   envoyé en `Authorization: Bearer`. Le serveur n’en garde qu’un hachage, le jeton est
   nommé par appareil et révocable. Un jeton en en-tête (et non en cookie) évite en prime
   le CSRF.

La révocation se fait des deux côtés : supprimer l’appareil dans Réglages et/ou le retirer
du tailnet.

### 3.3 Alternatives examinées

| Solution | Avantages | Inconvénients | Verdict |
| --- | --- | --- | --- |
| **Tailscale Serve** | tailnet privé, TLS valide, identité, zéro port ouvert | appli Tailscale des deux côtés, poste allumé | **recommandé** |
| Cloudflare Tunnel + Access | pas de VPN, auth SSO/OTP | flux de données chez un tiers, nom public, configuration | acceptable si Tailscale refusé |
| WireGuard + Caddy + mTLS maison | contrôle total | IP publique / port à ouvrir, certificats à gérer, plus fragile | déconseillé en perso |
| Partage de fichier (SMB, WebDAV, Syncthing, iCloud) | simple à mettre en place | **écritures concurrentes SQLite = corruption**, pas d’accès « live » sûr | à exclure |
| Port forwarding + jeton | simple | surface publique, brute-force, IP exposée | non |

### 3.4 Sécurité en couches

1. **Réseau** : tailnet WireGuard, ACL, aucun port public.
2. **Transport** : TLS fourni par Tailscale.
3. **Identité** : en-tête Serve vérifié, appareils tagged refusés ; jeton d’appareil
   révocable en seconde couche.
4. **Application** : allowlist des commandes (pas de SQL brut), validation des entrées,
   limite de taille des corps, limitation de débit (surtout l’appairage), contrôle de
   l’`Origin`, CSP stricte (`default-src 'self'`, pas de script inline).
5. **Données** : jamais le fichier ; une seule connexion SQLite (le `Mutex` existant) ;
   sauvegardes conservées ; chiffrement du disque du poste recommandé.
6. **Repli** : si Tailscale est absent, le serveur reste sur loopback (inaccessible depuis
   l’iPhone) ou n’est pas démarré ; aucune exposition accidentelle.

### 3.5 Accès depuis l’extérieur ou seulement chez soi

Tailscale fonctionne aussi bien sur le LAN que depuis l’extérieur : l’iPhone peut consulter
Sillage partout, tant que le poste est allumé et Tailscale connecté. Si l’on souhaite
limiter au domicile, l’ACL ou une règle de pare-feu peut restreindre l’accès aux adresses
du LAN. À trancher (voir § 8).

## 4. Travaux à réaliser

### Étape 1 — Transport web et serveur embarqué

- Extraire une couche de commandes partagée entre les commandes Tauri et les routes HTTP,
  pour garantir un comportement identique (mêmes fonctions `db::*`).
- Serveur HTTP lié à `127.0.0.1` : `GET /api/state`, mutations JSON, `GET /api/backup`,
  service des fichiers de la PWA.
- Authentification : en-tête `Tailscale-User-Login` + jeton `Authorization: Bearer`.
- `api.ts` : détecter Tauri (`__TAURI_INTERNALS__`) et basculer entre `invoke` et `fetch`.
  Sortir les appels `@tauri-apps/plugin-updater` / `plugin-process` du store pour les
  rendre inactifs en mode web.
- Tests Rust de l’authentification et des routes ; tests TS du transport.

### Étape 2 — PWA

- `manifest.webmanifest`, icônes PNG 180/192/512 (dont maskable), `apple-touch-icon`.
- Balises iOS : `apple-mobile-web-app-capable`, `apple-mobile-web-app-title`,
  `theme-color`, `viewport-fit=cover`.
- Service worker : cache de la coquille avec version, mise à jour et rechargement.
  Ne jamais mettre l’état financier dans le cache.
- UI : safe areas, `100dvh`, champs à 16 px minimum (évite le zoom iOS), modales en
  plein écran, tableaux défilants, barre d’onglets basse à évaluer.
- Réglages : masquer les actions propres au bureau (mise à jour Tauri, chemins).

### Étape 3 — Appairage et gestion des appareils

- Réglages → « Accès iPhone » : code d’appairage à durée courte, liste des appareils,
  révocation, activation/désactivation du serveur.
- Écran d’appairage dans la PWA.

### Étape 4 — Tailscale

- Documentation d’installation (poste + iPhone), activation de MagicDNS et des certificats
  HTTPS, commande `tailscale serve`, exemple d’ACL.
- Vérification sur iPhone réel : installation, plein écran, safe areas, réseau coupé,
  révocation.

### Étape 5 (plus tard) — Hors-ligne et sauvegarde web

- Lecture hors-ligne, puis écritures différées avec journal d’opérations.
- Import de sauvegarde depuis l’iPhone.
- Extraction éventuelle d’un binaire serveur sans interface, pour un poste toujours
  allumé (Raspberry Pi ou serveur maison) partageant le même code et la même base.

## 5. Contraintes iOS à ne pas oublier

- Installation **manuelle** : Safari → Partager → Sur l’écran d’accueil.
- HTTPS obligatoire ; l’icône d’accueil est un PNG, le SVG ne suffit pas.
- Stockage : une PWA installée a un quota et peut être évincée sous pression ; comme la
  vérité est sur le poste, perdre le cache est sans gravité. **Ne jamais stocker la seule
  copie des données sur l’iPhone.**
- Pas de synchronisation en arrière-plan : les échéances de récurrence sont prises en
  compte à l’ouverture / à l’action, comme aujourd’hui.
- L’application Tailscale doit rester connectée sur l’iPhone (VPN) ; le poste doit être
  allumé.
- Safari : safe areas, `100dvh`, `font-size` ≥ 16 px, `overscroll-behavior`.
- L’export de sauvegarde passe par un téléchargement dans Fichiers ; la restauration
  demandera une route d’import dédiée.

## 6. Ce qui reste hors périmètre

Synchronisation cloud, multi-utilisateur, application App Store, notifications, écriture
hors-ligne, connexion bancaire.

## 7. Pourquoi pas une application iOS native

Tauri 2 permet une cible iOS, mais la compilation et la signature exigent macOS + Xcode +
compte Apple Developer. Depuis Linux, la PWA est la solution pragmatique, et elle partage
au moins le même front Svelte. Une application SwiftUI native serait un second front à
maintenir, hors de portée sans Mac.

## 8. Décisions à prendre

1. **Transport** : Tailscale Serve (recommandé) ou Cloudflare Tunnel ?
2. **Jeton d’appairage en plus de l’identité Tailscale** : recommandé oui, pour la défense
   en profondeur en loopback.
3. **Portée réseau** : accessible partout via Tailscale (recommandé) ou seulement au LAN ?
4. **Navigation mobile** : conserver la barre horizontale existante ou passer à des
   onglets en bas ?
5. **Hors-ligne** : hors périmètre de la première version (recommandé).
