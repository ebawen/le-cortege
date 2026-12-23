# Guide de déploiement — La Boucle : Le Cortège

## 1. Build statique

```bash
npm ci
npm run build
du -sb dist   # environ 36,5 Mo (exigence < 50 Mo)
```

Le dossier `dist/` est entièrement statique et autonome. Il peut être servi par n'importe quel serveur HTTP (nginx, Python, Caddy, Traefik + middleware d'en-têtes…), à condition d'appliquer une politique de sécurité compatible avec Three.js et le décodeur Meshopt :

```
default-src 'self';
script-src 'self' 'wasm-unsafe-eval';
script-src-elem 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://static.cloudflareinsights.com;
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:;
font-src 'self' data:;
connect-src 'self' blob: data:;
media-src 'self' blob: data:;
worker-src 'self' blob:;
object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'self'
```

MIME types à configurer si le serveur ne les connaît pas nativement : `.glb` -> `model/gltf-binary`, `.mp3` -> `audio/mpeg`, `.json` -> `application/json`, `.js` -> `application/javascript`, `.bin` -> `application/octet-stream`.

## 2. Serveur Python fourni (`deploy/main.py`)

Stdlib uniquement (`http.server.ThreadingHTTPServer`), conçu pour tourner en conteneur non-root en lecture seule sur le code :

```bash
SITE_ROOT=/chemin/vers/dist PORT=8080 python3 deploy/main.py
```

- Sert `dist/` sur le port TCP **8080** (configurable via `PORT`).
- Racine du site configurable via `SITE_ROOT` (défaut `/site`).
- Route de santé : `GET /health` -> `200 ok` (utilisée par les probes Kubernetes).
- Envoie `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options` et gère `GET` et `HEAD`.

## 3. Archive de release GitHub

Le déploiement Kubernetes télécharge l'archive publique de la release GitHub et vérifie son empreinte SHA-256 avant de décompresser dans un volume `emptyDir` partagé avec le conteneur serveur (le modèle 3D et les 100+ MP3 dépassent la taille maximale des ConfigMaps).

```bash
tar -czf cortege-site-v1.0.0.tar.gz -C dist .
sha256sum cortege-site-v1.0.0.tar.gz
gh release create v1.0.0 cortege-site-v1.0.0.tar.gz --repo ebawen/le-cortege --title "La Boucle : Le Cortège v1.0.0" --notes "Build jouable Web (dist/)"
```

Le SHA-256 obtenu est reporté dans `deployment.yaml` (champ `env SITE_HASH` du conteneur `initContainers` `fetch-site`).

## 4. Déploiement GitOps Kubernetes (k3s + Argo CD) sur cortege.mohaz.fr

Le projet est isolé dans son propre namespace et sa propre Application Argo **`cortege`**, sans toucher aux applications `laboucle` ou `meandre` ni au reverse-proxy Traefik partagé du namespace `kube-system`.

Manifests versionnés dans le dépôt `ebawen/gitops` :

- `apps/cortege/namespace.yaml` : namespace `cortege`.
- `apps/cortege/deployment.yaml` :
  - initContainer `python:3.12-slim` (épinglé par digest) qui télécharge `cortege-site-v1.0.0.tar.gz` depuis la release GitHub, vérifie `sha256`, extrait dans `/site` (`tarfile` avec `filter="data"`) et vérifie la présence de `/site/index.html` ;
  - conteneur `python:3.12-slim` exécutant `python /app/main.py` (script servi par le ConfigMap `cortege-server`), `readOnlyRootFilesystem: true`, `runAsNonRoot`, `drop: ["ALL"]`, probes HTTP sur `/health` port `8080`.
- `apps/cortege/service.yaml` : Service ClusterIP `cortege` port `8080`.
- `apps/cortege/ingress.yaml` : Ingress Traefik (`ingressClassName: traefik`) pour le host `cortege.mohaz.fr`, TLS secret `cortege-letsencrypt-tls`.
- `apps/cortege/certificate.yaml` : certificat Let's Encrypt via `ClusterIssuer` `letsencrypt-cloudflare` (DNS-01, couvre le domaine exact sans wildcard DNS manuel).
- `apps/cortege/networkpolicy.yaml` : ingress autorisé uniquement depuis Traefik (`kube-system`) sur 8080 ; egress DNS (UDP/TCP 53 vers `kube-system`) et HTTPS (TCP 443 vers Internet, pour l'initContainer de téléchargement).
- `apps/cortege/kustomization.yaml` : ressources + `configMapGenerator` de `main.py` (un hash de ConfigMap unique est régénéré à chaque modification du serveur pour forcer le rollout).
- `bootstrap/cortege/appproject.yaml` et `bootstrap/cortege/application.yaml` (référencés dans `bootstrap/kustomization.yaml`) : AppProject et Application Argo `cortege` avec synchronisation automatique (`prune: false`, `selfHeal: true`, `ServerSideApply=true`).

Après push sur `main` de `ebawen/gitops`, Argo CD synchronise l'application. Sur ce cluster, chaque AppProject nécessite aussi son **secret de dépôt Git scopé par projet** (`project` dans `data`, `sshPrivateKey` pour `git@github.com:ebawen/gitops.git`), créé hors Git (comme `repo-ebawen-gitops-laboucle`) : sans lui, Argo tente un agent SSH et échoue avec `SSH agent requested but SSH_AUTH_SOCK not-specified` (statut `Unknown`). Vérifications :

```bash
sudo -n k3s kubectl -n argocd get application cortege
sudo -n k3s kubectl -n cortege get pods,svc,ingress,certificate
curl -fsSI https://cortege.mohaz.fr/
curl -fsS https://cortege.mohaz.fr/health
```

Si une nouvelle version du build est publiée : mettre à jour l'URL de l'archive et `SITE_HASH` dans `apps/cortege/deployment.yaml`, committer et pousser, puis laisser Argo synchroniser (ou ajouter l'annotation `argocd.argoproj.io/refresh: hard` sur l'Application). Avec `prune: false`, supprimer manuellement les anciens ConfigMaps `cortege-server-*` qui ne sont plus référencés par le Deployment afin que l'état Argo repasse à `Synced`.
