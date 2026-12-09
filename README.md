# Clubly (nom provisoire)

**Le bureau de ton club dans une appli.** Membres, familles, planning et convocations, cotisations, documents, annonces et notifications, pour les clubs sportifs et les associations.

- **Front** : React 18 + Vite, PWA installable (manifest + service worker), mobile d'abord
- **Back** : Node.js + Express, PostgreSQL, Web Push (VAPID)
- **Langue** : français, montants en euros, fuseau Europe/Paris
- **Thèmes** : clair et sombre (suit le téléphone par défaut, bouton soleil / lune pour choisir, choix mémorisé)

---

## Tester en 3 minutes

1. Installe **Node.js 20+** (nodejs.org) et une base **PostgreSQL** :
   - soit PostgreSQL sur ton PC (postgresql.org/download, garde le mot de passe choisi) puis crée une base `clubly` (pgAdmin, ou `createdb clubly`)
   - soit une base gratuite **Supabase** (Project Settings → Database → Connection string)
2. Dézippe, ouvre un terminal dans le dossier `clubly`, puis :
   ```bash
   cp server/.env.example server/.env      # Windows : copy server\.env.example server\.env
   ```
   Dans `server/.env`, mets ta connexion dans `DATABASE_URL` (ex : `postgres://postgres:TONMOTDEPASSE@localhost:5432/clubly`).
3. ```bash
   npm run setup     # installe tout, crée les tables, ajoute les données de démo
   npm run dev       # ouvre http://localhost:5173
   ```

**Comptes de démo** (mot de passe `clubly123`) :

| Compte | Pour tester |
|---|---|
| `president@clubly.test` | Le bureau : tout gérer |
| `coach@clubly.test` | L'entraîneur U13 : planning, présences, annonces |
| `parent@clubly.test` | La maman de Yanis : répondre, documents, cotisation |
| `parent2@clubly.test` | Le papa de Léo |
| `admin@clubly.test` | L'équipe Clubly : validation des clubs sur `/admin` |

`npm run seed` remet les données de démo à zéro quand tu veux.
Sur ton téléphone (même wifi) : `http://IP-DE-TON-PC:5173`.

---

## Lancer en local

Prérequis : Node 20+, PostgreSQL 14+.

```bash
npm install && npm run install:all
cp server/.env.example server/.env
```

Dans `server/.env`, renseigne :

| Variable | À quoi ça sert |
|---|---|
| `DATABASE_URL` | Connexion Postgres |
| `JWT_SECRET` | Longue chaîne aléatoire (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`) |
| `PLATFORM_ADMIN_EMAILS` | **Ton e-mail** : te donne l'accès à `/admin` pour valider les clubs |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Notifications push : génère-les avec `npm run vapid --prefix server` |
| `VAPID_SUBJECT` | `mailto:` de contact |
| `UPLOAD_DIR` | Dossier privé des fichiers déposés |

```bash
createdb clubly
npm run db:init        # crée / met à jour le schéma (rejouable sans risque)
npm run dev            # API http://localhost:4000 · appli http://localhost:5173
```

> Les notifications push et l'installation de l'appli nécessitent un build de production (`npm run build --prefix client`) servi en HTTPS (ou sur localhost).

---

## Fonctionnalités

| Phase | Contenu | Statut |
|---|---|---|
| 0 | Socle : comptes (cookie httpOnly, mots de passe bcrypt), schéma Postgres | ✅ |
| 1 | Création du club en 2 étapes, saison automatique, équipes, tableau de bord + checklist | ✅ |
| 2 | Membres (fiches, recherche, filtres), invitations par lien (14 j, usage unique), parent ↔ enfant, vue parent | ✅ |
| 3 | Planning : entraînements / matchs / événements, répétition hebdo, convocation auto, réponses présent / absent | ✅ |
| 4 | Cotisations : création en masse, échéances, paiements multiples (espèces, chèque, virement, carte, Pass'Sport…), retards, exonération, relances, export CSV | ✅ |
| 5 | Vérification du club par justificatifs + documents des membres (certificat, questionnaire santé, autorisation parentale…) | ✅ |
| 6 | Annonces (club ou équipe, épinglables), centre de notifications, push, rappel la veille, appli installable | ✅ |

### Rôles
- **admin** (bureau) : tout gérer
- **coach** : voit les membres, gère le planning, les présences et les annonces
- **member** (membre / parent) : sa fiche et celles de ses enfants, ses réponses, ses documents, ses cotisations
- **admin plateforme** (`PLATFORM_ADMIN_EMAILS`) : valide ou refuse les clubs sur `/admin`

### Vérification des clubs
1. Le créateur renseigne le nom officiel, le **RNA** (format contrôlé), le SIRET (clé contrôlée) et le président.
2. Il dépose : récépissé de préfecture **ou** parution au JO, statuts **ou** PV désignant le président, **pièce d'identité** du président.
3. À l'envoi, il certifie sur l'honneur. Le dossier est alors verrouillé.
4. L'équipe Clubly contrôle sur `/admin` (4 points à cocher, lien vers l'Annuaire des entreprises) puis valide ou refuse avec un motif.
5. Tant que le club n'est pas validé, tout est utilisable **sauf les invitations des familles**. Un RNA ne peut appartenir qu'à un seul club vérifié.

### Notifications envoyées
| Événement | Qui |
|---|---|
| Nouvelle convocation / séances récurrentes | Joueurs convoqués + parents |
| Changement d'horaire ou de lieu, annulation | Convoqués |
| Rappel la veille (non-répondants : « tu n'as pas répondu ») | Convoqués |
| Annonce | Tout le club ou l'équipe ciblée |
| Document déposé par un parent | Bureau |
| Document validé / refusé (avec motif) | Membre + parents |
| Relance de cotisation (bouton « Notifier dans l'appli ») | Membre + parents |
| Club vérifié / refusé | Bureau |

Chaque notification apparaît dans l'appli (cloche + badge) et en push sur les appareils où l'utilisateur l'a activée. Sur iPhone, il faut d'abord ajouter l'appli à l'écran d'accueil : l'appli l'explique.

### Sécurité
- Tous les droits sont vérifiés côté serveur sur chaque route (pas seulement masqués dans l'interface).
- Fichiers : type contrôlé sur le contenu réel (PDF, JPG, PNG, WEBP, HEIC), 10 Mo max, noms aléatoires, hors dossier public, servis uniquement après contrôle d'accès.
- Limitation des tentatives de connexion, validation de toutes les entrées (zod), requêtes SQL paramétrées.

---

## En ligne

- **Appli** : https://clubly-gamma.vercel.app (projet Vercel `clubly`, équipe wsdf)
- **Base** : projet Supabase `checkcar`, schéma isolé `clubly`, rôle dédié `clubly_app` (aucun accès aux schémas `public` / `subly`, RLS activé, rien d'exposé à l'API publique Supabase)
- **Fichiers** : stockés en base (`STORAGE=db`, 4 Mo max par fichier, limite Vercel)
- **Rappels de la veille** : Vercel Cron, chaque jour à 17h UTC → `/api/cron/reminders` (protégé par `CRON_SECRET`)
- **Données de démo** : `ENABLE_SEED=1` + appel de `/api/dev/seed?secret=SEED_SECRET`, puis remettre `ENABLE_SEED=0` (⚠️ remet la base Clubly à zéro)
- Variables d'environnement : voir `server/.env.example` + `DATABASE_SSL=1`, `DB_SCHEMA=clubly`, `STORAGE=db`, `UPLOAD_MAX_MB=4`, `CRON_SECRET`, `SEED_SECRET`

## Mise en ligne (conseillé)

| Élément | Option simple |
|---|---|
| Base de données | Supabase ou Neon (Postgres managé) |
| API Node | Render, Railway ou Fly.io (un seul processus, le rappel de la veille tourne dedans) |
| Front | Vercel ou Netlify (build `client/`), avec une réécriture `/api/*` vers l'API |
| Fichiers | **Remplacer le disque local** par Supabase Storage ou S3 (`server/src/lib/uploads.js`) |

À faire avant la prod :
- `NODE_ENV=production` (cookies `secure`), `JWT_SECRET` fort, `CLIENT_ORIGIN` = ton domaine
- Clés VAPID générées une seule fois et conservées (les changer casse les abonnements push)
- Sauvegardes automatiques de la base
- Mentions légales, politique de confidentialité (données de mineurs et de santé : base légale, durée de conservation, droit à l'effacement)

## Prochaines idées
- Paiement en ligne des cotisations (API partenaire HelloAsso, puis Stripe à l'international)
- E-mails (invitations, relances) via Resend
- Coachs limités à leurs équipes, multi-saisons et archivage
- Abonnement des clubs (gratuit < 50 membres, puis 15 à 30 €/mois)

---

## API (résumé)

- **Auth** : `POST /api/auth/register|login|logout`, `GET /api/auth/me`
- **Club** : `POST /api/clubs`, `GET /api/clubs/:id`, `POST|GET|PATCH|DELETE /api/clubs/:id/teams[/:teamId]`
- **Membres** : `GET|POST /api/clubs/:id/members`, `GET|PATCH|DELETE .../members/:memberId`
- **Invitations** : `POST /api/clubs/:id/invitations`, `GET /api/invitations/:token` (public), `POST /api/invitations/:token/accept`
- **Planning** : `GET|POST /api/clubs/:id/events`, `GET|PATCH|DELETE .../events/:eventId`, `PUT .../events/:eventId/attendance/:memberId`
- **Cotisations** : `GET /api/clubs/:id/memberships`, `POST .../bulk`, `GET .../mine`, `GET .../export.csv`, `GET|PATCH|DELETE .../:msId`, `POST .../:msId/payments`, `DELETE .../:msId/payments/:pid`, `POST .../:msId/remind`
- **Vérification** : `GET|PUT /api/clubs/:id/verification`, `POST .../docs`, `DELETE .../docs/:docId`, `GET .../docs/:docId/file`, `POST .../submit`
- **Admin plateforme** : `GET /api/platform/verifications`, `GET /api/platform/clubs/:id`, `POST /api/platform/clubs/:id/approve|reject`
- **Documents** : `GET /api/clubs/:id/documents`, `GET .../documents/mine`, `GET|POST .../members/:memberId/documents`, `PATCH|DELETE .../documents/:docId`, `GET .../documents/:docId/file`
- **Annonces** : `GET|POST /api/clubs/:id/announcements`, `PATCH|DELETE .../announcements/:aid`
- **Notifications** : `GET /api/notifications`, `GET /api/notifications/unread`, `POST /api/notifications/read`, `GET /api/push/key`, `POST /api/push/subscribe|unsubscribe|test`
