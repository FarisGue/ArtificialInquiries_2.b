# ArtificialInquiries_2.b

Current application: https://FarisGue.github.io/ArtificialInquiries_2.b/

## Current authentication and data architecture

- Omeka Guest authentication provides an independent local user session.
- Omeka API identity and credential keys authorize local Task and Exercise CRUD.
- GitHub OAuth and Google OAuth identify external users. Their client secrets exist only in Vercel environment variables; Vercel functions perform token exchange.
- The Vercel proxy serves common Omeka reads and supports writes to `items` for authorized GitHub accounts. The local Omeka CRUD has separate configuration.
- CAS Paris 8 authentication uses the university's official CAS endpoint and a restricted server-side ticket validator.

### Common Omeka proxy configuration

Set these server-side variables in the Vercel project that serves `api/omeka-proxy.js`, then redeploy that project.

| Variable | Purpose |
| --- | --- |
| `OMEKA_KEY_IDENTITY` | Identity for the Omeka API key used by the proxy. |
| `OMEKA_KEY_CREDENTIAL` | Credential for that Omeka API key. |
| `OMEKA_WRITE_GITHUB_USER_IDS` | Comma-separated numeric GitHub user IDs allowed to create common Omeka items. |

Use an Omeka account with the permissions needed to create items. Enter the two Omeka secrets in Vercel only. The proxy verifies the existing GitHub access token before any write. Participant, survey, and Exercise 2.b task operations use the common proxy independently of the local Omeka form. Common reads work without the write variables.

### CAS Paris 8 configuration

CAS is independent of Omeka Guest, API-key CRUD, GitHub, and Google. No CAS
password or ticket is stored by the application. The official CAS base URL is
`https://cas.univ-paris8.fr/cas`; login, validation, and logout respectively use
`/login`, `/serviceValidate`, and `/logout` beneath that base URL.

1. Confirm that the GitHub Pages callback service is registered/allowed by Paris 8.
2. In Vercel, optionally set `CAS_SERVER_URL` to the official base URL; the
   endpoint defaults to the same official value.
3. In Vercel, optionally set `CAS_SERVICE_URL` to the callback URL; the endpoint
   defaults to the production callback. A comma-separated list
   may be used when both callbacks are registered:
   `http://127.0.0.1:5500/cas-callback.html` and
   `https://FarisGue.github.io/ArtificialInquiries_2.b/cas-callback.html`.
4. Redeploy the Vercel functions and the static GitHub Pages site.

The backend accepts only the two callback URLs above, validates tickets through
CAS `serviceValidate`, returns minimal parsed identity data, and never returns
the raw CAS XML. An invalid or missing runtime URL disables the CAS login button.

Local Exercise CRUD discovers the common `artinq:Exercice` class, the `Artificial Inquiries – Exercice` resource template, and the `dcterms:title`, `dcterms:description`, `artinq:numero`, `artinq:titre`, `artinq:pageVademecum`, and optional `artinq:aPourExemple` properties. The shared `artinq` vocabulary is provided in `artificial_inquiries.ttl`.

## Security note about the database export

Database export: the public repository includes `omk_sanitized.sql`, a sanitized Omeka S database export for academic demonstration. Authentication, user, API-key, global-setting, and session data have been removed for security, and retained academic records have no user ownership dependency.

The former `omk.sql` database dump is intentionally excluded from the public repository because it contained administrator and historical session data. Recreate a sanitized academic export if a database snapshot is required. Do not commit users, password hashes, sessions, CSRF data, API keys, or authentication records. The sensitive former version remains in Git history; history has not been rewritten.

## Présentation

Ce projet est une adaptation numérique de l'exercice 2b
"All the Things You Could Do" du document
*Artificial Inquiries: A Vademecum for Workers in the Age of AI*.

L'exercice original invite l'utilisateur à réfléchir aux tâches qu'il réalise
actuellement sans l'aide d'un LLM et à identifier les tâches pour lesquelles
une intelligence artificielle pourrait apporter une assistance.

L'objectif n'est pas uniquement d'automatiser le travail, mais d'étudier
comment l'IA peut augmenter les capacités de l'utilisateur.

## Thème

Le projet s'inscrit dans le thème :

**LLM Wiki Is Not a Magic Knowledge Machine**

Plus généralement, le projet s'intéresse à la gestion des connaissances
assistée par l'intelligence artificielle.

La question principale est :

**Comment l'IA peut-elle aider à organiser et maintenir les connaissances
sans remplacer le jugement humain ?**

## Exercice choisi

L'exercice choisi est :

**Exercise 2b – All the Things You Could Do**

Dans l'exercice original, l'utilisateur doit réfléchir aux tâches qu'il
effectue sans LLM et imaginer les tâches pour lesquelles un LLM pourrait
l'aider.

L'idée importante est la différence entre :

- automation : déléguer une tâche à la machine ;
- augmentation : utiliser l'IA pour améliorer ou étendre les capacités humaines.

## Adaptation numérique

L'exercice a été transformé en une application web appelée :

**Human or AI? – Knowledge Task Mapper**

L'utilisateur peut ajouter une tâche puis déterminer le niveau d'assistance
qu'il souhaite recevoir de l'IA.

Trois catégories sont proposées :

- Human Only
- AI Can Assist
- AI Can Do Most of the Task

L'utilisateur peut également préciser :

- ce que l'IA peut faire ;
- ce qui doit rester sous contrôle humain ;
- pourquoi il a choisi ce niveau d'assistance.

## Exemple

Exemple de tâche :

**Organize my university notes**

L'utilisateur peut choisir :

**AI Can Assist**

L'IA peut :
- organiser les notes ;
- résumer les documents ;
- connecter les idées.

L'humain conserve :
- la vérification de l'information ;
- le choix des sources ;
- la décision finale.

## Fonctionnement de l'application

L'application contient quatre étapes :

### 1. Introduction

Présentation de l'exercice et de son objectif.

### 2. Task

L'utilisateur ajoute une tâche et indique son importance et sa fréquence.

### 3. Reflection

L'utilisateur choisit ce que l'IA peut faire et ce qui doit rester sous
contrôle humain.

### 4. Results

L'application affiche les tâches dans trois catégories :

Human Only | AI Can Assist | AI Can Do Most of the Task

Une synthèse est ensuite générée à partir des réponses de l'utilisateur.

## Technologies utilisées

Le prototype utilise uniquement :

- HTML5
- CSS3
- JavaScript

Aucun framework ou serveur n'est nécessaire.

Les données sont enregistrées localement dans le navigateur grâce à
`localStorage`.

## Pourquoi ces technologies ?

HTML permet de créer la structure de l'application.

CSS permet de gérer l'interface graphique et le responsive design.

JavaScript permet de gérer les interactions, les tâches, les résultats
et le stockage local.

Le choix de technologies simples permet de créer un prototype léger,
facile à exécuter et facile à comprendre.

## Stockage des données

Chaque tâche contient plusieurs informations :

- nom de la tâche ;
- importance ;
- fréquence ;
- niveau d'assistance de l'IA ;
- rôles attribués à l'IA ;
- responsabilités humaines ;
- justification de l'utilisateur.

Ces informations sont stockées dans le navigateur avec `localStorage`.

## Objectif pédagogique

L'objectif du prototype n'est pas de décider automatiquement quelles tâches
doivent être confiées à l'IA.

L'utilisateur reste responsable de cette décision.

L'outil sert principalement à provoquer une réflexion sur la répartition
du travail entre humain et intelligence artificielle.

## Lancer le projet

Télécharger ou cloner le repository.

Puis ouvrir simplement :

`index.html`

dans un navigateur web.

Aucune installation supplémentaire n'est nécessaire pour le prototype.

## Omeka S CRUD Interface

`response.html`, `response.css` and `response.js` provide a framework-free,
static interface for creating, reading, updating and deleting `artinq:Task`
items through the Omeka S REST API. No build, npm dependency or backend is
required for this page. The existing vocabulary and database files are unchanged.

### Local usage

1. Start XAMPP.
2. Start Apache and MySQL.
3. Access your Omeka S installation and import the artinq vocabulary if needed.
4. Open `response.html` in a browser (preferably served by a local static server).
5. Enter the Omeka base URL, for example `http://localhost/omeka-s`.
6. Select **Omeka API Keys** and enter the identity and credential keys generated
   in your Omeka user's API keys tab. The user must have permission to edit items.
7. Save configuration and click **Test connection**.
8. Create, read, update or delete Tasks. Existing AIRole, HumanResponsibility and
   Reflection items are loaded into the resource selectors. Delete asks for confirmation.

Configuration, including keys, is saved in this browser's localStorage. This is
only a university/local prototype: use a trusted browser and clear configuration
when finished. Keys are never hard-coded. Debug output redacts keys, although
Omeka's query-string authentication still makes them visible to the browser's
network tools and potentially server logs.

### API and data handling

- `GET /api/items?per_page=1` tests the connection.
- Paginated `GET /api/properties` and `GET /api/resource_classes` discover IDs.
- Paginated `GET /api/items?resource_class_id=...` loads Tasks and related resources.
- `GET /api/items/{id}` loads the current item for editing.
- `POST /api/items`, `PATCH /api/items/{id}` and `DELETE /api/items/{id}` perform writes.

Requests use `fetch()`. Public GET requests are attempted without credentials
first. When both keys are supplied in API Keys mode, authenticated reads follow
so private resources and metadata are retained. Writes require `key_identity`
and `key_credential` query parameters. Invalid credentials are reported instead
of silently falling back to public data.

JSON-LD literal values include discovered `property_id` values. Related items use
`type: resource:item` with `value_resource_id`. New Tasks receive the discovered
`artinq:Task` class and are public. PATCH preserves unrelated RDF metadata and
additional literal values because Omeka replaces its value collection during
partial updates. The editor changes the first literal value and first Reflection
link, retaining additional existing values. A fresh read detects intervening
changes before saving (this is not an atomic server-side concurrency lock).

Reference: [Omeka REST API](https://omeka.org/s/docs/developer/api/rest_api/)
and [resource value format](https://omeka.org/s/docs/developer/api/rest_api_reference/).

### GitHub Pages and connection limitations

Commit these files and enable GitHub Pages for your repository's branch and root
folder under **Settings > Pages**. The intended URL is:
`https://FarisGue.github.io/ArtificialInquiries_2.b/response.html`.
All asset links are relative and work under a repository subpath.

Localhost always refers to the visitor's own computer. Publishing this page does
not publish Omeka. For other visitors, use a reachable Omeka installation,
preferably HTTPS. Omeka/Apache must allow the page's origin through CORS, including
GET, POST, PATCH, DELETE, OPTIONS and the Content-Type request header. Configure
preflight responses on the server; client JavaScript cannot bypass CORS. HTTPS
pages may encounter mixed-content or local-network browser restrictions when
connecting to HTTP/local servers. Browser fetch errors cannot reliably distinguish
these restrictions from an offline server, so the interface explains the likely causes.

**Local prototype** supports anonymous public API reads; writes require API Keys.
GitHub and Google OAuth use secure Vercel token-exchange functions. CAS uses a separate Vercel ticket-validation function when configured.

The navigation link points to the repository root. This checkout does not contain
an `index.html` main application yet; restore that page to make this link lead to
the original mapper.

### Verification

Run `node --check response.js` for an optional developer syntax check (Node is not
needed to use the page). For a live acceptance test, connect to your own Omeka,
create a disposable Task with related resources, edit it, refresh it, then delete
it. Check that unrelated metadata survives editing, invalid keys show an error,
configuration survives reload, and Clear configuration removes the saved keys.
Also test a narrow mobile viewport. No real Omeka writes are performed as part
of the automated mocked API checks.

### Local user authentication (Guest 3.4.45)

The **User Authentication** section provides Email, Password, Login and Logout.
It uses a separate Guest request function and never changes the administrative
API key configuration or the authentication used by CRUD requests.

- `loginUser()` sends JSON `{email, password}` to `POST /api/guest/login`
  with cookies enabled. `/api/login` is used only after HTTP 404 or 405.
  A jSend `status: success` is required; HTTP 200 alone is not sufficient.
- Guest's returned `data.session_token.key_identity` and `key_credential` are
  stored with their Omeka base URL in sessionStorage, under a separate key.
  No password or full user profile is stored. If storage is blocked, the token
  remains in memory for the current page only.
- `getCurrentUser()` calls `GET /api/users/me` using only these Guest credentials,
  or `GET /api/guest/me` with cookies for a cookie-only session.
  The UI displays the email returned by Omeka. Restored sessions are verified
  before the authenticated state is shown. Rejected/expired sessions are removed.
- `logoutUser()` calls `POST /api/guest/logout` with cookies and clears
  session data. If the server cannot be reached, local data is still cleared and
  the page explicitly reports that server logout was not confirmed.

Canonical Guest routes use `credentials: include`. Token verification at
`/api/users/me` omits cookies so that the returned Guest keys determine identity.
If canonical logout is unavailable or its cookie session is invalid, compatibility
`/api/logout` is attempted with the returned Guest keys and cookies enabled.
The administrative CRUD keys and requests are unchanged. Cookie-only sessions
store just the server URL and a cookie-session marker; cookies remain browser-managed.
Passwords are cleared after a login attempt. Temporary console diagnostics show
HTTP status, content-type and a sanitized parsed response; passwords, credentials
and tokens are redacted. Omeka's jSend failure message is displayed, while invalid
JSON is reported separately from network/CORS errors. Closing the tab removes
its sessionStorage but does not revoke a server-side token: use Logout to revoke it.
Guest can invalidate previous session tokens when the same user logs in elsewhere.

In Guest module settings, enable API login for the intended user role and allow
the page's origin. The server must support CORS for all three endpoints, including
OPTIONS/JSON preflight. Cookie requests require an explicit allowed origin (not
`*`) and `Access-Control-Allow-Credentials: true`; browser cookie policies also
apply. For production, use HTTPS. GitHub, Google, and CAS are independent from Guest authentication and Omeka API-key CRUD.

The optional developer checks `node --check response.js` and
`node response.test.cjs` cover the existing CRUD behavior plus mocked Guest login,
invalid credentials, restoration, expiry, logout, offline cleanup and credential
isolation. Node is only a test tool; the page itself remains plain static HTML,
CSS and JavaScript. Live authentication requires a configured Omeka instance and
an actual user account; mocked tests do not verify that server's CORS settings.

Implementation reference: [Guest 3.4.45 API controller](https://github.com/Daniel-KM/Omeka-S-module-Guest/blob/3.4.45/src/Controller/ApiController.php)
and [Guest module documentation](https://omeka.org/s/modules/Guest/).
