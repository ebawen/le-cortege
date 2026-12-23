# La Boucle : Le Cortège

Jeu 3D troisième personne jouable dans un navigateur desktop **ou mobile (tactile)**, en français, public **18+**.
Tu incarnes **Sacha**, 26 ans, qui manifeste dans les rues réelles de **La Boucle** (Besançon) face aux CRS. Cinq niveaux minutés (5, 6, 6, 6, 7 minutes — **30 minutes** au total), des choix moraux et **trois fins multiples**.

Œuvre de fiction parodique : aucun propos haineux ni apologie de la violence réelle. Les manifestants ne sont pas des méchants ; les CRS sont l'adversaire mécanique, mais le jeu montre aussi leur fatigue et leur peur.

## Jouer (version publique)

- URL : **https://cortege.mohaz.fr**
- Navigateur récent avec **WebGL 2.0** : sur ordinateur Chrome, Firefox ou Edge ; sur téléphone ou tablette Chrome ou Safari. Le mode tactile s'active automatiquement sur les écrans tactiles mobiles (`pointer: coarse`), et peut être forcé avec `?touch=1` (`?touch=0` pour forcer le clavier/souris).

## Contrôles

### Sur téléphone / tactile

- **Joystick en bas à gauche** : marcher ; pousser le joystick à fond fait courir Sacha.
- **Glisser à droite sur l'écran (hors boutons)** : orienter la caméra (sensibilité réglable dans Options).
- **Boutons à droite** : **Lancer** (projette le type d'objet sélectionné vers la visée), **Esquive**, **Cri** (pendant un QTE on peut aussi taper directement sur les anneaux **CRI**), **Agir** (interagir / secourir / parler).
- **Icônes d'objets en bas au centre** : toucher une icône sélectionne le projectile (pavé, mortier, bouteille, poubelle) ; les boutons à côté activent masque, sérum, bandage ou barricade.
- **Boutons en haut à droite sous les jauges** : **Sac** (inventaire détaillé) et **❚❚** (pause / reprendre / options).
- **Choix moraux** : toucher directement le bouton A ou B de la carte ; Sacha continue de se déplacer au joystick.
- Le jeu fonctionne en paysage (recommandé) et en portrait (une suggestion non bloquante propose de tourner le téléphone).

### Sur ordinateur

> **v1.1.0** : refonte de la voie vocale (une seule voix active, sous-titre égal au texte du MP3 joué, narration d'objectif au départ de chaque niveau), échelle métrique réelle (personnages 1,78 m, caméra à hauteur d'épaule 1,99 m, vitesse piétonne), suppression des silhouettes procédurales, équipements CRS rattachés aux os de tête et des mains, fenêtres/portes posées par raycast sur les murs 3D, ombres directionnelles et choix moraux non bloquants.

| Touche / souris | Action |
|---|---|
| **ZQSD / WASD** | Déplacement de Sacha (Shift : courir) |
| **Souris** | Orientation de la caméra (clic dans la fenêtre pour capturer le pointeur, ou glisser-cliquer ; molette : zoom) |
| **Clic gauche** | Lancer le projectile sélectionné vers la visée |
| **Clic droit** | Esquive |
| **Espace** | Cri de ralliement (QTE de rythme : taper Espace quand l'anneau rejoint le cercle jaune) |
| **E** | Interagir : secourir un blessé, ramasser un sérum / masque au sol, parler à un CRS isolé |
| **Tab** | Inventaire (se ferme avec Tab ou Échap) |
| **Échap** | Pause |
| **3 / 4 / 5 / 6** | Choisir Mortier (max 3) / Pavé (max 10) / Bouteille (max 5) / Poubelle (max 2) |
| **G / X / R / B** | Masque à gaz / sérum physiologique / bandage / construire une barricade |
| **1 / 2** | Pendant un choix moral : choisir l'option A (1) ou B (2) |

## Les 5 niveaux (30 minutes)

| Niveau | Titre | Lieu | Durée | Objectif |
|---|---|---|---|---|
| 1 | Le cortège | Rue des Granges | 5 min | Tenir le cortège jusqu'à la place de la Révolution |
| 2 | Les gaz | Grande Rue | 6 min | Traverser la Grande Rue sans perdre le cortège |
| 3 | Le pont | Pont Battant | 6 min | Traverser le pont, rejoindre La Boucle |
| 4 | Les mortiers | Place de la Révolution | 6 min | Tenir la place, repousser les CRS |
| 5 | La préfecture | Préfecture | 7 min | Atteindre la grille, faire reculer le préfet |

## Les six barres (HUD)

- **Cortège** (jaune fluo, haut gauche) : unité du groupe. À 0, le cortège se disperse -> game over (reprise possible au checkpoint).
- **Violence** (rouge, sous Cortège) : chaque projectile lancé l'augmente de +5 à +15. Au-dessus de 80, charge massive des CRS et dégâts ×2. Au-dessus de 60, charge déclenchée.
- **Solidarité** (bleu, haut droite) : confiance. Sous 20, les manifestants ne suivent plus Sacha. Au-dessus de 50 ils suivent ; au-dessus de 70 ils aident les blessés.
- **Réponse** (grise, sous Solidarité) : **toujours à zéro**. Le préfet ne répond jamais. Un running gag tragique aussi porté par des voix off régulières.
- **Santé** et **Souffle** (compléments mécaniques du cahier des charges, sous Cortège à gauche) : dans les gaz sans masque Souffle baisse de 2/s et Santé de 1/s ; le masque à gaz annule ces dégâts mais réduit le champ de vision de 30 % ; le sérum physiologique restaure 30 de Souffle. Santé à 0 : réapparition au dernier checkpoint.
- **Chansons partisanes** : jouées en boucle quand le cortège est uni (Cortège ≥ 55), coupées quand le cortège se disperse (Cortège < 45). Six chansons en rotation : *On est là*, *La rue est à nous*, *On lâche rien*, *Résistance*, *L'Internationale*, *Bella ciao*.

Les trois fins (« La Rue », « La Préfecture », « Le Pont ») dépendent des choix cumulés (merci/humanité et dureté/violence, gestes de non-violence envers un CRS apeuré, atteinte de la grille). Voir `docs/FINS.md`.

## Voix, sous-titres, musiques et bruitages

100 % des répliques et textes de jeu sont doublés en français avec ElevenLabs, **pré-générés en fichiers MP3 statiques** servis par le même domaine (aucun appel API en temps réel depuis le navigateur). Arborescence conforme au cahier des charges :

```
public/audio/
  voices/   sacha_01..10.mp3, camille_01..06.mp3, rene_01..07.mp3, piou_01..07.mp3,
            crs_01..09.mp3, berthelot_01..06.mp3, prefet_01..04.mp3, foule_01..06.mp3
            + voix off de transition / objectif / checkpoints / fins / choix (sacha voix off)
  music/    niveau1..5.mp3, chanson_on_est_la.mp3, chanson_la_rue_est_a_nous.mp3,
            chanson_on_lache_rien.mp3, chanson_resistance.mp3, internationale.mp3, bella_ciao.mp3
  sfx/      gaz.mp3, mortier.mp3, lbd.mp3, matraque.mp3, sirene.mp3, radio.mp3,
            foule.mp3, vitre.mp3, incendie.mp3, poubelle.mp3
```

`public/data/dialogues.json` (et `docs/DIALOGUES.json` / `docs/DIALOGUES.md`) contient pour chaque entrée : identifiant (`id`), personnage (`character` / `speaker`), texte (`text`), fichier audio (`audio`), durée en secondes (`duration`, mesurée avec `ffprobe`) et contexte (`context`).

Effets spéciaux appliqués à la synthèse : voix CRS filtrée façon radio, préfet sonorisé haut-parleur distant, Les Piou-Piou toniques et aigus, voix off posée de Sacha.

## Build en local

Prérequis : Node.js 20+ et Python 3.12+.

```bash
npm install
npm run build      # exécute node build.mjs -> produit dist/ (environ 36,5 Mo < 50 Mo)
```

Le build minifie le bundle JavaScript (`app.<hash>.js` via esbuild), copie le HTML, les styles, le modèle 3D de Besançon, les textures, les 14 modèles d'avatars compressés Meshopt, leurs banques d'animations et tous les MP3. `dist/index.html` charge ensuite uniquement des fichiers du même domaine.

## Serveur local avec les en-têtes de production (CSP)

```bash
SITE_ROOT="$PWD/dist" PORT=8931 python3 deploy/main.py
# ouvrir http://127.0.0.1:8931
```

Le serveur envoie la Content Security Policy nécessaire au décodeur Meshopt/WASM et aux textures `blob:` (`script-src 'self' 'wasm-unsafe-eval'`, `connect-src 'self' blob: data:`, etc.), un endpoint `/health` et des réponses `GET`/`HEAD`.

## Scripts de génération (optionnels, idempotents)

- `tools/catalog.py` : casting voix, 79 répliques/textes avec contexte, métadonnées des 5 niveaux et 3 fins.
- `tools/gen_voices.py` : synthèse TTS ElevenLabs (reprend uniquement les MP3 manquants dans `/tmp/cortege_tts_raw`), conversion MP3 64 kbps, filtres par personnage, mesure des durées et écriture de `dialogues.json` / `DIALOGUES.md`. Lit `ELEVENLABS_API_KEY` dans l'environnement ou `~/.hermes/profiles/ada/.env`.
- `tools/gen_music_sfx.py` : génération séquentielle (avec retries sur HTTP 429) des 10 SFX et 11 musiques/chansons via les endpoints ElevenLabs dédiés.
- `tools/gen_routes.py` : calcul préalable (A*) des 5 itinéraires sur la grille de navigation de Besançon (`public/data/nav.bin`) vers `public/data/routes.json`.

Ces scripts ne sont **jamais** appelés par le jeu en production.

## Documentation et licences

- `docs/DEPLOIEMENT.md` : guide de déploiement (local, archive release, GitOps Kubernetes / Argo CD).
- `docs/DIALOGUES.md` / `docs/DIALOGUES.json` : liste complète et contexte des dialogues doublés.
- `docs/FINS.md` : les 3 fins, conditions exactes et choix moraux.
- `CREDITS.txt` et `public/avatars/LICENSE-ROCKETBOX.md` : licences et attributions (servies également à `/CREDITS.txt` et `/avatars/LICENSE-ROCKETBOX.md`).
