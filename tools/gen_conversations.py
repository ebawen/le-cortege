#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Conversations multi-personnages et chants scandés réalistes pour Le Cortège.
Modèle ElevenLabs eleven_v3 (tags expressifs), API en mp3_44100_128 puis encodage mono 80 kbps.
Les tags [expressifs] sont retirés du sous-titre affiché (subtitle = parole exacte)."""
import os, sys, json, re, time, subprocess, concurrent.futures, urllib.request

ROOT = '/home/mohaz/projects/le-cortege'
OUT_DIR = os.path.join(ROOT, 'public/audio/voices_live')
RAW_DIR = '/tmp/cortege_live_raw'
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(RAW_DIR, exist_ok=True)

env = open('/home/mohaz/.hermes/profiles/ada/.env').read()
KEY = [l.split('=', 1)[1].strip().strip('"').strip("'") for l in env.splitlines() if l.startswith('ELEVENLABS_API_KEY=')][0]

# char key -> (voice_id, label, pitch_ratio, radio)
CHARS = {
    'camille':   ('hFgOzpmS0CMtL2to8sAl', 'Camille', 1.0, False),
    'rene':      ('6DEjyaHWnTHsvXM5Byys', 'Le Grand René', 1.0, False),
    'piou':      ('Xy5q4w05TJGcKXPWeWoz', 'Les Piou-Piou', 1.0, False),
    'sacha':     ('GPAQQPp9dazaB2bl4zg9', 'Sacha', 1.0, False),
    'militant':  ('2EuzZ3s05snGYhNj8uRM', 'Un manifestant', 0.97, False),
    'militante': ('McVZB9hVxVSk3Equu8EH', 'Une manifestante', 1.03, False),
    'riverain':  ('a5n9pJUnAhX4fn7lx3uo', 'Un habitant du quartier', 0.95, False),
    'marchand':  ('iKX6IXB415Hh5bn2eNhP', 'Un commerçant', 1.0, False),
    'riveraine': ('McVZB9hVxVSk3Equu8EH', 'Une voisine', 1.0, False),
    'crs':       ('z7CsRcSt1mjWPk2rlNTR', 'CRS', 1.0, False),
    'crsRadio':  ('z7CsRcSt1mjWPk2rlNTR', 'CRS (radio)', 1.0, True),
    'berthelot': ('6vTyAgAT8PncODBcLjRf', 'Mme Berthelot', 1.0, False),
    'prefet':    ('ohItIVrXTBI80RrUECOD', 'Le préfet', 1.0, False),
}

# (id, contexte déclencheur, titre court, [(char, texte tts), ...])
# contexte utilisé par l'orchestrateur : 'palmiers', 'marche', 'crs', 'gaz', 'blesses', 'ville', 'hotel_de_ville', 'radio_crs'
CONVS = [
    ('palm_01', 'palmiers', 'Les palmiers du Pont Battant', [
        ('militant', "[ironique] T'as vu les palmiers, là ? Posés dans leurs pots sur le Pont Battant, comme si on était à Nice !"),
        ('militante', "Deux cent cinquante mille balles, qu'on nous dit. Deux cent cinquante mille balles de budget municipal pour des plantes vertes !"),
        ('piou', "[énervé] Et quand tu rentres en vélo sur le quai, y a plus personne qui s'arrête au niveau du fleuve. C'est du décor, que des palmiers !"),
    ]),
    ('palm_02', 'palmiers', 'La French Riviera sans la mer', [
        ('marchand', "Cypriani a dit qu'ils voulaient donner une image de « French Riviera » à Besançon. Je te jure, je l'ai entendu à la radio."),
        ('riverain', "La French Riviera, ici ? On est au bord du Doubs, il gèle en novembre, et on met des palmiers ! Il y a jamais eu de mer à Besançon."),
        ('militant', "C'est exactement pour ça que la banderole « On lâche rien » est restée scotchée sur un palmier pendant six jours, personne l'a enlevée !"),
    ]),
    ('palm_03', 'palmiers', "L'interpellation du 13 juin", [
        ('militante', "Le 13 juin, Benoît Cypriani est passé sur le pont à vélo. Il a grimpé sur le muret, il a collé son slogan sur le palmier."),
        ('militant', "Et la police l'a emmené en voiture pour « vérification d'identité ». Pour un autocollant sur un pot de fleurs, sérieux ?"),
        ('rene', "Une vérification d'identité qui tourne en garde à vue médiatique, puis en plainte de la ville contre lui. On marche sur la tête."),
        ('camille', "Résultat : tout le monde parle de lui et de ses palmiers. La mairie a réussi son effet Streisand, version Riviera."),
    ]),
    ('palm_04', 'palmiers', 'La plainte de la ville', [
        ('habitant_fake', 'x') if False else ('riverain', "[outré] Tu savais que la Ville de Besançon a porté plainte contre Cypriani ? Contre un mec tout seul avec un sticker !"),
        ('militant', "Plainte pour dégradation de biens publics… alors que le pot est resté indemne et qu'ils ont déplacé la manif sur sa tête."),
        ('militante', "L'avocat a plaidé la liberté d'expression, et le tribunal l'a relaxé. Le maire aurait mieux fait de laisser tomber."),
    ]),
    ('palm_05', 'palmiers', 'Déplacer les pots devant la mairie', [
        ('sacha', "Si ces palmiers en pot sont le symbole de la dépense, on va faire mieux que de les laisser sur le pont : on les déplace devant l'hôtel de ville !"),
        ('piou', "[excité] Bougez le pot de droite, je prends le gauche ! Attention à la terre, il est lourd le bougre."),
        ('militante', "[essoufflée] On y va… un, deux, trois ! Pose-le droit, là, devant la porte de l'hôtel de ville. Comme ça Fagaut les arroses tous les matins."),
        ('rene', "Et on remet la banderole « French Riviera » bien en face. Pour que personne oublie qui paie l'arrosage."),
    ]),
    ('palm_06', 'palmiers', 'Fagaut et les pots qui tournent en eau de boudin', [
        ('militant', "Le retrait des palmiers annoncé début juillet, il tient sa promesse ou pas ?"),
        ('marchand', "Il a dit qu'on reverrait les palmiers l'année prochaine. Tant qu'ils tiennent debout dans leur pot, ils font de la pub au maire."),
        ('militante', "[moqueur] À Besançon, on plante pas des palmiers, on plante des dépenses. Tiens, voilà le proverbe bisontin."),
    ]),
    ('palm_07', 'palmiers', 'Retrait des palmiers début juillet', [
        ('riverain', "Ils les ont retirés, tu as vu ? Fin juin, début juillet, ils ont vidé le Pont Battant de ses pots."),
        ('militant', "Ouais, parce que la plupart des palmiers en pot finissent par crever en hiver ici, et le coût d'entretien a fini par lui revenir en pleine figure."),
        ('camille', "C'est pas que les arbres qui comptent. C'est qui décide de l'argent public, et qui ose poser la question sur le pont sans se faire embarquer."),
    ]),
    ('palm_08', 'palmiers', "Les vrais arbres de la Boucle", [
        ('riverain', "Dans la Boucle, on a déjà les platanes des quais et les arbres du parc Chamars. À quoi bon acheter des palmiers du bout du monde ?"),
        ('marchand', "Et ils prennent la place sur les trottoirs étroits du Battant. Les poussettes et les vélos, ça passe plus."),
        ('piou', "Une seule photo de nous avec nos slogans devant les pots, et ils ont perdu la bataille des images."),
    ]),
    ('marche_01', 'marche', 'Cortège au pas de l’oie', [
        ('militant', "On avance trop vite devant, les gars du milieu sont à cent mètres ! On se regroupe aux quais."),
        ('militante', "Laissez passer les poussettes et les gens à pied ! Le cortège n'est pas une course de fond."),
        ('rene', "Tiens le rythme, écoute la bande-son et les slogans. Quand on scande ensemble, on marche ensemble."),
        ('sacha', "Reinforcement à droite, on remonte le flux ! On tient la chaîne humaine, personne ne se fait couper du groupe."),
    ]),
    ('marche_02', 'marche', 'Négociation avec la mairie', [
        ('militante', "Berthelot propose de nous recevoir en salle de conseil à huis clos, juste trois représentants. Et le cortège, il en fait quoi ?"),
        ('camille', "On envoie deux porte-parole, pas pour signer quoi que ce soit, pour poser nos exigences. Le reste du cortège reste visible dehors."),
        ('rene', "Bien vu. La dernière fois qu'on a envoyé trois personnes en salle, elles en sont sorties avec un communiqué qu'elles n'avaient pas écrit."),
        ('militant', "Alors accord pour entendre Camille, mais pas de clôture de parcours tant qu'il n'y a rien de signé noir sur blanc."),
    ]),
    ('marche_03', 'marche', 'Désaccord pacifiques / déterminés', [
        ('habitant_crs_skip', 'x') if False else ('marchand', "Vous êtes sympas, mais si ça casse mes vitrines, je ferme boutique et je ne rouvre pas demain !"),
        ('militant', "On n'est pas là pour casser les petits commerçants. Les banques et les agences d'intérim, peut-être. Pas votre boulangerie."),
        ('rene', "On dissuade les casses, on protège les devantures. Et on veut que les médias montrent ça au lieu de chercher trois poubelles qui brûlent."),
    ]),
    ('marche_04', 'marche', 'Itinéraire de la Boucle', [
        ('militant', "La tête du cortège remonte par les Remparts, ça coince au niveau des barrières. On passe par les Ponts Jumeaux ?"),
        ('camille', "Les Ponts Jumeaux sont plus larges, mais il y a un cordon de CRS qui remonte de la rive gauche. Éclaireur va vérifier."),
        ('militant', "Éclaireur ici, passage libre côté quai mais un fourgon bloque la montée du pont. On contourne par les ruelles du Battant."),
    ]),
    ('marche_05', 'marche', "Motivation en milieu de parcours", [
        ('militante', "[fatigué] Trois heures qu'on marche, j'ai les jambes en coton… mais on arrive à l'hôtel de ville."),
        ('militant', "Tiens, bois un coup. Tu penses à ceux qui sont restés sur le canapé en nous traitant de casseurs, t'as pas le droit de t'arrêter maintenant."),
        ('piou', "On est là, on est là, même si le maire ne veut pas ! Allez, la dernière ligne droite, tous derrière la bannière !"),
    ]),
    ('marche_06', 'marche', "Pourquoi on marche aujourd'hui", [
        ('riverain', "Moi je suis descendu de chez moi parce que mon fils a eu une amende de contravention pour rien, et que plus personne ne dit rien."),
        ('militante', "C'est ça le problème : tant qu'ils pensent que tout le monde dort, ils peuvent tout décider sans consulter."),
        ('rene', "Une manif, ça sert à faire de la politique là où elle manque : dans la rue, sous les fenêtres de ceux qui décident."),
    ]),
    ('crs_01', 'crs', 'Ligne de CRS devant nous', [
        ('militante', "[inquiet] Le cordon de CRS bloque toute la rue, ils ont sorti les boucliers… On s'écarte un peu."),
        ('militant', "Doucement, personne ne court ! C'est quand on stresse et qu'on serre les rangs d'un coup qu'ils chargent."),
        ('rene', "On lève les mains ouvertes pour montrer qu'on n'est pas armés. On chante, on reste debout, on avance pas sur leurs casques."),
        ('camille', "Rétrogradez de deux mètres sur la gauche, là il y a un passage dégagé entre les barrières. On passe par là."),
    ]),
    ('crs_02', 'crs', "Un échange entre deux CRS", [
        ('crsRadio', "[ton professionnel] Équipe deux à gauche, maintenez la ligne de barrières. Pas d'avancée tant que la consigne ne change pas."),
        ('crs', "Bien reçu. Le cortège s'arrête à quinze mètres, ils chantent. On attend le calme avant de remonter le dispositif."),
    ]),
    ('crs_03', 'crs', 'Pression sur le pont', [
        ('crs', "Ils poussent à l'extrémité du pont, les gars. On soudouche la prise de la barrière et on remet la ligne."),
        ('crsRadio', "Conserver le cordon. Garder les distances, ne pas s'isoler devant la banderole."),
    ]),
    ('crs_04', 'crs', 'Manifestants face aux casques', [
        ('piou', "Ils ont des casques, des boucliers, des grenades… Et nous on a des pancartes en carton."),
        ('militante', "C'est justement pour ça qu'il faut pas les toucher. Dès qu'un seul les touche, ils ont le prétexte qu'ils attendent."),
        ('sacha', "Regardez les visières. Gardez les distances, serrez pas les copains devant. Leur chef nous observe."),
    ]),
    ('crs_05', 'crs', 'Avertissement radio préfet', [
        ('crsRadio', "Appel du PC central, mesure de maintien du périmètre. Tenir la position au niveau du rond-point."),
        ('crs', "On tient la position. Dites au PC que la foule est dense mais qu'on gère sans mouvement d'humeur."),
    ]),
    ('gaz_01', 'gaz', 'Nuage lacrymogène', [
        ('militant', "[tousse, paniqué] Gaz, gaz ! Ça brûle les yeux, baisse la tête et sors par le côté, cours pas tout droit !"),
        ('militante', "Donne-moi ton masque ou mets ton t-shirt sur ta bouche ! Ne frotte surtout pas tes yeux avec tes mains !"),
        ('riverain', "Couvrez-vous le visage et marchez vite, l'œil sèche au bout d'une minute si vous respirez pas la fumée !"),
        ('sacha', "Qui a de l'eau ? Donnez de l'eau à la fille au gilet jaune, elle voit plus rien ! On la sort ensemble !"),
    ]),
    ('gaz_02', 'gaz', 'Solidarité dans les gaz', [
        ('militante', "Tiens-toi à mon bras, je te guide. Ne lâche pas ma main et ouvre les yeux doucement une fois à l'abri."),
        ('militant', "Ça va, ça picote moins… On est tous sortis du nuage ? Tu vois quelqu'un qui manque ?"),
        ('rene', "On a perdu le contact avec le milieu du cortège. On s'arrête deux minutes ici, le temps que tout le monde nous rejoigne."),
    ]),
    ('gaz_03', 'gaz', 'L’après-gaz', [
        ('marchand', "La fumée rentre par ma porte, je dois fermer le magasin ! Vous allez m'asphyxier mes clients aussi !"),
        ('militant', "Désolé, on remonte par l'autre trottoir ! Personne veut vous nuire, on passe par derrière."),
        ('militante', "C'est la deuxième salve depuis les barrières. On garde la direction de l'hôtel de ville mais on évite la ruelle étroite."),
    ]),
    ('blesse_01', 'blesses', 'Blessé au sol', [
        ('militant', "[alarmé] À terre ! Il y a quelqu'un à terre près des barrières, qui appelle les secours ?"),
        ('militante', "Bouge pas ! Couvre-le avec ta veste, on l'entoure de trois personnes et on dégage l'espace autour de lui."),
        ('rene', "Libérez le passage aux soigneurs ! Les secouristes arrivent par la droite, ouvrez la chaîne humaine !"),
        ('sacha', "On ralentit tout le cortège ici. Personne passe par-dessus lui, on le protège et on avance doucement après."),
    ]),
    ('blesse_02', 'blesses', 'Soin et entraide', [
        ('militante', "T'es conscient ? Respire, c'est bon, on est avec toi. Dites au cortège de s'écarter, il a besoin d'air."),
        ('militant', "J'ai le kit de premiers soins dans mon sac. Gardez les téléphones un peu reculés, on fait de la place."),
        ('camille', "Le cortège s'arrête cinq minutes. C'est ça la solidarité : on ne laisse personne derrière."),
    ]),
    ('ville_01', 'ville', 'Le pont et la vie quotidienne', [
        ('riverain', "J'habite juste au-dessus du pont. D'un côté ils mettent des pots de fleurs à deux cent mille euros, de l'autre le gymnase de quartier n'a plus de toit."),
        ('militant', "Et quand tu écris à la mairie, on te répond que le dossier est « en cours d'étude » depuis trois ans."),
        ('marchand', "Moi ce que je vois, c'est les touristes qui photographient les palmiers en se demandant ce qu'ils font à Besançon."),
    ]),
    ('ville_02', 'ville', 'Un quartier qui se réveille', [
        ('riveraine', "Vous pouvez pas imaginer le bruit quand le cortège est passé sous ma fenêtre, mon chien a failli sauter du troisième étage !"),
        ('militant', "[riant] Pardon madame ! On fait des chansons pour que vous vous penchiez à la fenêtre, pas pour effrayer les chiens."),
        ('riveraine', "Bah justement, je suis descendue avec mon cabas. Puisque les jeunes descendent, on va les soutenir !"),
    ]),
    ('ville_03', 'ville', 'Budget de la ville', [
        ('militant', "Deux cent cinquante mille euros, c'est combien de places en crèche à Besançon ?"),
        ('militante', "Ou de rénovation de lycées, ou de ramassage des déchets. Là, c'est parti dans des pots de terre cuite importés."),
        ('rene', "C'est ça qu'on doit marteler dans le mégaphone. Chaque euro jeté dans un palmier, c'est un service public qu'on oublie."),
    ]),
    ('ville_04', 'ville', 'La préfecture au bout', [
        ('camille', "Si on arrive devant la Préfecture, on se regroupe sur l'esplanade sans toucher aux grilles."),
        ('militant', "On dépose la lettre revendicative avec trois porte-parole ? Et les autres restent visibles derrière leurs pancartes."),
        ('rene', "Oui. On montre qu'on est nombreux, disciplinés, et qu'on a pas peur. C'est ça qui fait plier les préfets."),
    ]),
    ('hotel_01', 'hotel_de_ville', 'Devant l’hôtel de ville', [
        ('sacha', "Ça y est, on est devant l'hôtel de ville ! Placez les palmiers au centre du parvis, bien alignés avec la porte !"),
        ('piou', "Les voilà, les « French Riviera » bisontines ! On récupère les pots et on les met au pied du balcon du maire."),
        ('militante', "Et on scande bien fort : Fagaut, Fagaut, viens voir tes palmiers ! S'il sort sur le balcon, on aura une photo d'anthologie."),
        ('marchand', "Trois heures qu'on les promène à travers la ville… Ils ont plus bougé que nos dossiers de crèche !"),
    ]),
    ('hotel_02', 'hotel_de_ville', 'Berthelot sur le parvis', [
        ('berthelot', "Sachez que la municipalité est prête à écouter vos revendications, mais ce déplacement des palmiers relève de la provocation."),
        ('camille', "Une provocation, Madame le Maire ? Ce sont des pots de fleurs à vous, déposés devant votre porte. On vous les rend."),
        ('berthelot', "Ces plantes ont coûté de l'argent public et l'interpellation du Monsieur Cypriani a été menée conformément à la loi."),
        ('rene', "La loi ? Le tribunal l'a relaxé ! Alors parlez-nous budget et consultez-nous avant de refaire la Riviera à Besançon."),
    ]),
    ('radio_01', 'radio_crs', 'Liaison radio avec le préfet', [
        ('prefet', "[voix calme et solennelle] Préfecture au commandement de l'unité mobile. Où en est le cortège au point de ralliement ?"),
        ('crsRadio', "Unité mobile à la Préfecture. Cortège dense, encadrement des palmiers en cours sur le parvis de l'hôtel de ville. Effectifs en place."),
        ('prefet', "Ne pas disperser par la force sans ordre de mon cabinet. Tenez le périmètre et confirmez toutes les cinq minutes."),
    ]),
    ('radio_02', 'radio_crs', 'Intervention ordonnée', [
        ('crsRadio', "Radio rappel, tous postes. Manifestation stationnaire devant l'hôtel de ville, attention aux objets volumineux déplacés par les manifestants."),
        ('crs', "Cinq et quatre compris. Les pots de terre cuite sont trop lourds pour nous gêner, on bloque l'accès du perron."),
    ]),
]

# Clean bad tuple trick artifacts (none in output since ternary evaluates)
SCENES = []
def strip_tags(t):
    return re.sub(r'\[[^\]]*\]', '', t).replace('  ', ' ').strip()

for cid, ctx, title, turns in CONVS:
    conv_turns = []
    for i, (ch, txt) in enumerate(turns):
        assert ch in CHARS, f'Unknown char {ch} in {cid}'
        label = CHARS[ch][1]
        tid = f'{cid}_{i+1}'
        conv_turns.append({
            'id': tid,
            'char': ch,
            'speaker': label,
            'role': 'A' if i % 3 == 0 else ('B' if i % 3 == 1 else 'C'),
            'text': txt,
            'subtitle': strip_tags(txt),
            'audio': f'audio/voices_live/{tid}.mp3',
        })
    SCENES.append({'id': cid, 'context': ctx, 'title': title, 'turns': conv_turns})

def tts_one(vk, text, dest_raw, dest_out):
    if os.path.exists(dest_out) and os.path.getsize(dest_out) > 900:
        return dest_out
    voice_id, _label, pitch, radio = CHARS[vk]
    body = {
        'text': text,
        'model_id': 'eleven_v3',
        'voice_settings': {'stability': 0.5, 'similarity_boost': 0.8, 'speed': 1.0},
    }
    for attempt in range(3):
        try:
            req = urllib.request.Request(
                f'https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128',
                data=json.dumps(body).encode('utf-8'),
                headers={'xi-api-key': KEY, 'Content-Type': 'application/json'}, method='POST')
            with urllib.request.urlopen(req, timeout=120) as r:
                data = r.read()
            open(dest_raw, 'wb').write(data)
            break
        except Exception as e:
            if attempt == 2:
                raise
            time.sleep(2 + attempt * 2)
    af = []
    if radio:
        af.append('highpass=f=420,lowpass=f=4600,acompressor=threshold=-20dB:ratio=4:attack=5:release=80')
    else:
        af.append('highpass=f=65,acompressor=threshold=-21dB:ratio=2.2:attack=8:release=90')
    if abs(pitch - 1.0) > 0.001:
        af.append(f'asetrate=44100*{pitch},aresample=44100')
    af.append('loudnorm=I=-19:TP=-2:LRA=8')
    cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-i', dest_raw,
           '-af', ','.join(af), '-ac', '1', '-ar', '44100', '-b:a', '80k', dest_out]
    subprocess.run(cmd, check=True)
    return dest_out

def dur_of(path):
    out = subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path])
    return round(float(out.decode().strip()), 2)

jobs = []
for sc in SCENES:
    for t in sc['turns']:
        jobs.append((t['char'], t['text'], os.path.join(RAW_DIR, t['id'] + '.mp3'), os.path.join(ROOT, 'public', t['audio'])))

# Chants / slogans: 4 voix différentes qui scandent le même slogan -> vrai chœur de rue (vérifié par Whisper ensuite)
CHANT_SPECS = [
    ('chant_on_est_la', 'On est là ! On est là !', 'Chœur de la rue', 'on_est_la'),
    ('chant_fagaut_palmiers', 'Fagaut, Fagaut, vends tes palmiers !', 'Chœur de la rue', 'fagaut_palmiers'),
    ('chant_riviera', 'Pas de Riviera sans mer ! Pas de Riviera sans mer !', 'Chœur de la rue', 'riviera'),
    ('chant_on_lache_rien', 'On lâche rien ! On lâche rien !', 'Chœur de la rue', 'on_lache_rien'),
]
CHANT_VOICES = [
    ('sacha', 0, 1.0),
    ('piou', 105, 0.96),
    ('camille', 205, 1.04),
    ('militant', 310, 1.08),
]
for cid, text, label, slug in CHANT_SPECS:
    chant_dir = '/tmp/chant_raw_' + slug
    os.makedirs(chant_dir, exist_ok=True)
    for idx, (vk, delay, pitch) in enumerate(CHANT_VOICES):
        vp = os.path.join(chant_dir, f'v{idx}.mp3')
        vo = os.path.join(chant_dir, f'v{idx}_p.mp3')
        if not os.path.exists(vp) or os.path.getsize(vp) < 500:
            voice_id = CHARS[vk][0]
            body = {'text': text, 'model_id': 'eleven_v3', 'voice_settings': {'stability': 0.35, 'similarity_boost': 0.8, 'speed': 0.94}}
            req = urllib.request.Request(
                f'https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128',
                data=json.dumps(body).encode(), headers={'xi-api-key': KEY, 'Content-Type': 'application/json'}, method='POST')
            with urllib.request.urlopen(req, timeout=120) as r:
                open(vp, 'wb').write(r.read())
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', vp, '-af', f'asetrate=44100*{pitch},aresample=44100,atempo=0.96', '-ac', '1', vo], check=True)
    # Mix with delays + street reverb + loudnorm -> replace the instrumental-only files in audio/music/ with REAL chants!
    inputs = []
    for idx in range(len(CHANT_VOICES)):
        inputs += ['-i', os.path.join(chant_dir, f'v{idx}_p.mp3')]
    delays = []
    for idx, (vk, delay, pitch) in enumerate(CHANT_VOICES):
        delays.append(f'[{idx}:a]adelay={delay},volume={0.9 if idx==0 else 0.78}[a{idx}]')
    mix_line = ''.join(f'[a{idx}]' for idx in range(len(CHANT_VOICES))) + f'amix=inputs={len(CHANT_VOICES)}:duration=longest,highpass=f=110,aecho=0.8:0.32:55:0.18,acompressor=threshold=-16dB:ratio=3,loudnorm=I=-16:TP=-1.5[out]'
    dst = os.path.join(ROOT, 'public/audio/music', f'chanson_{slug}.mp3' if slug != 'fagaut_palmiers' else 'chanson_fagaut_palmiers.mp3')
    # existing CHANT_ROTATION uses chanson_on_est_la, chanson_qui_paie, chanson_besanc... keep filenames on rotation keys!
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error'] + inputs + ['-filter_complex', ';'.join(delays) + ';' + mix_line, '-map', '[out]', '-ac', '1', '-ar', '44100', '-b:a', '80k', dst], check=True)
    print('CHANT_OK', dst, os.path.getsize(dst), flush=True)

# Also chant_on_est_la has matching rotation name; chant_fagaut_palmiers will be added to CHANT_ROTATION in audio.js if present.

print('Generating', len(jobs), 'live dialogue lines...', flush=True)
with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
    futs = {ex.submit(tts_one, j[0], j[1], j[2], j[3]): j for j in jobs}
    done = 0
    for fut in concurrent.futures.as_completed(futs):
        fut.result()
        done += 1
        if done % 25 == 0:
            print(f'  {done}/{len(jobs)} lines done', flush=True)

for sc in SCENES:
    for t in sc['turns']:
        t['duration'] = dur_of(os.path.join(ROOT, 'public', t['audio']))

out_doc = {
    'model': 'eleven_v3',
    'note': 'Sous-titres = parole exacte sans les tags expressifs. Vérifié généré par ElevenLabs.',
    'conversations': SCENES,
}
with open(os.path.join(ROOT, 'public/data/conversations.json'), 'w', encoding='utf-8') as f:
    json.dump(out_doc, f, ensure_ascii=False, indent=1)

total_bytes = sum(os.path.getsize(os.path.join(ROOT, 'public', t['audio'])) for sc in SCENES for t in sc['turns'])
print('ALL_TTS_DONE scenes=', len(SCENES), 'turns=', sum(len(s['turns']) for s in SCENES), 'bytes=', total_bytes, flush=True)
