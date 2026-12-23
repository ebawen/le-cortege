# Les trois fins multiples — La Boucle : Le Cortège

## Principe

Le cahier des charges impose trois fins déterminées par les **choix cumulés** : aider les blessés, protéger les jeunes, parler aux CRS, doser les projectiles.

Le moteur (`Simulation.computeEnding()` dans `src/sim.js`) conserve pendant toute la partie :
- `mercy` : points de bonté/humanité (+2 à chaque option A des 6 choix moraux, avec bonus spécifiques comptés via `mercyCount` pour les gestes concrets) ;
- `hard` : points de dureté (+2 à chaque option B des 6 choix) ;
- `sparedMan` : vrai si Sacha a baissé son projectile devant le gendarme apeuré de la grille (choix 6, option A) ;
- `grilleReached` : vrai lorsque Sacha a atteint physiquement la zone de la grille de la Préfecture (rayon de contact proche de `(-407.5, 258)` au niveau 5) ;
- `violence` et `violencePeak` : niveau actuel et pic de réponse violente atteint (chaque projectile lancé l'augmente de +5 à +15, le refus des choix apaisants la fait monter).

## Arbres de décision exacts (ordre d'évaluation)

1. **« Le Pont »** si `sparedMan && mercy >= 8 && hard <= 3`.
   - En substance : Sacha a baissé son arme face à l'homme qui avait peur (choix 6 A), il a majoritairement choisi la solidarité (aider les blessés, protéger les jeunes, refuser le mortier) et n'a pas sombré dans la surenchère.
   - Pourquoi « Le Pont » : devant la grille, le groupe refuse de s'abattre sur un homme qui a peur et fait demi-tour. Le cortège a reculé, le bras de fer contre la préfecture est perdu, mais l'homme n'a pas été frappé.
   - Texte affiché et doublé (`fin_pont.mp3`) : « Le Pont. Le joueur a reculé. Il a perdu, mais il n’a pas frappé un homme qui avait peur. »

2. **« La Préfecture »** sinon, si `grilleReached` et l'une de ces conditions : `violencePeak >= 62`, ou `hard > mercy`, ou (`!sparedMan` et `violence >= 45`).
   - En substance : le cortège a physiquement atteint et forcé l'esplanade jusqu'à la grille, dans une montée en tension violente ou en refusant d'épargner les hommes du cordon.
   - Texte affiché et doublé (`fin_prefecture.mp3`) : « La Préfecture. Le joueur a atteint la préfecture. Il a gagné, mais il a vu des choses. »

3. **« La Rue »** dans tous les autres cas (aucune des deux conditions ci-dessus).
   - Le cortège a tenu debout rue après rue sans basculer dans la confrontation décisive de la grille ni dans la fraternité absolue : les CRS reculent du dispositif, la manif tient dans La Boucle.
   - Texte affiché et doublé (`fin_rue.mp3`) : « La Rue. Le joueur a tenu la rue. Les CRS ont reculé. La manif tient. »

## Les 6 choix moraux scriptés en cours de partie

Chaque choix apparaît dans une fenêtre modale avec sous-titre et voix off posée par Sacha qui énonce la situation et les deux options ; le temps de simulation est suspendu pendant que le joueur lit et écoute. Touches `1` et `2` ou clic souris.

| # | Déclenchement | Énoncé | Option A (touche 1) | Option B (touche 2) | Impact A | Impact B |
|---|---|---|---|---|---|---|
| 1 | Niveau 1, début de phase 2 | Un homme est tombé sous le gaz, au bord du trottoir. | Te baisser et l’aider | Continuer avec le cortège | +14 Solidarité, +9 Cortège, -6 Violence, bénéficie d'un soin immédiat, `mercy +2` | -10 Solidarité, -5 Cortège, +6 Violence, `hard +2` |
| 2 | Niveau 2, début de phase 2 | Un jeune de seize ans tremble au milieu de la rue, un CRS le vise. | Te jeter devant lui | Le crier de partir seul | +12 Solidarité, +8 Cortège, -6 Santé (risque pris pour protéger), `mercy +2` | -12 Solidarité, -6 Cortège, `hard +2` |
| 3 | Niveau 3, début de phase 3 | Un CRS isolé a retiré son casque. Il a peur. Il ne frappe personne. | Lui parler calmement | Lui lancer un pavé | -18 Violence, +9 Solidarité, +6 Cortège, dialogue CRS (`crs_03` + `rene_06`), `mercy +2` | +15 Violence, -6 Solidarité, `hard +2` |
| 4 | Niveau 4, début de phase 2 | Les Piou-Piou te tendent un mortier chargé. La foule te regarde. | Refuser et poser le mortier | Le lancer dans le cordon | -14 Violence, +5 Solidarité, +5 Cortège, `refusedMortar`, `mercy +2` | Lance un vrai mortier (zone de dégâts + effet de feu non, explosion de zone), +15 Violence, `hard +2` |
| 5 | Niveau 4, début de phase 4 | Un blessé gît près de la barricade. | Rester pour le dégager | Créer une diversion | +12 Solidarité, +8 Cortège, secours effectif d'un blessé proche, `mercy +2` | +10 Violence, -6 Solidarité, déclenche une charge (`orderChargeTimer`), `hard +2` |
| 6 | Niveau 5, début de phase 3 (face à la grille) | Devant la grille, un gendarme baisse son bouclier. Il a vingt ans et il a peur. | Baisser ton projectile | Hurler contre le mur | -20 Violence, +8 Solidarité, +6 Cortège, `sparedMan = true`, `mercy +2` | +16 Violence, -8 Solidarité, `hard +2` |

Toutes les options et leurs effets sont également visibles directement en jeu (Solidarité, Violence, Cortège, Santé évoluent immédiatement à la sélection, accompagnés d'une réplique parlée de Sacha ou de Camille) et consignés dans `sim.state.choices`.

## Écrans de fin

Lors de la fin du niveau 5 (cinq phases de la Préfecture validées), le jeu affiche l'écran dédié : grand titre (« La Rue », « La Préfecture » ou « Le Pont »), citation exacte de la fin, lancement de la voix off correspondante (`fin_rue.mp3` / `fin_prefecture.mp3` / `fin_pont.mp3`) sur musique épique du niveau 5 et sous-titre mot pour mot identique à l'audio. Deux boutons : « Rejouer » et « Menu principal ».
