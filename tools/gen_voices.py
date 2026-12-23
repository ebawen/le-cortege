#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Génère les voix ElevenLabs pré-rendues (idempotent), convertit en MP3 64 kbps,
écrit public/data/dialogues.json, docs/DIALOGUES.json et docs/DIALOGUES.md."""
import os, sys, json, subprocess, concurrent.futures, time, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from catalog import CATALOG, VOICE_CAST, LEVEL_TITLES, ENDINGS, CHOICES

ROOT = '/home/mohaz/projects/le-cortege'
OUT_DIR = os.path.join(ROOT, 'public/audio/voices')
RAW_DIR = '/tmp/cortege_tts_raw'
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(RAW_DIR, exist_ok=True)

env = open('/home/mohaz/.hermes/profiles/ada/.env').read()
KEY = [l.split('=', 1)[1].strip().strip('"').strip("'") for l in env.splitlines() if l.startswith('ELEVENLABS_API_KEY=')][0]

FILTERS = {
    'crs': "highpass=f=650,lowpass=f=3100,acompressor=threshold=-18dB:ratio=6,aecho=0.8:0.45:22:0.12",
    'prefet': "highpass=f=220,lowpass=f=4200,aecho=0.8:0.35:35:0.10",
    'piou': "asetrate=44100*1.045,aresample=44100",
    'rene': "equalizer=f=140:t=q:w=1.2:g=2.5",
    'camille': "equalizer=f=3200:t=q:w=1.4:g=1.5",
}

def tts(text, voice_id, settings, dest, model='eleven_v4'):
    body = {
        'text': text,
        'model_id': model,
        'voice_settings': {
            'stability': settings['stability'],
            'similarity_boost': 0.85,
            'style': settings['style'],
            'speed': settings['speed'],
        },
    }
    req = urllib.request.Request(
        f'https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128',
        data=json.dumps(body).encode('utf-8'),
        headers={'xi-api-key': KEY, 'Content-Type': 'application/json'}, method='POST')
    with urllib.request.urlopen(req, timeout=90) as r:
        data = r.read()
    if len(data) < 500:
        raise RuntimeError(f'TTS too small ({len(data)} bytes) for {voice_id}')
    open(dest, 'wb').write(data)

def convert(src, dst, vk):
    cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-i', src]
    if vk in FILTERS:
        cmd += ['-af', FILTERS[vk]]
    cmd += ['-ac', '1', '-ar', '44100', '-b:a', '64k', dst]
    subprocess.run(cmd, check=True)

def convert_crowd(srcs, dst):
    # 3 voix décalées = chœur de rue
    cmd = ['ffmpeg', '-y', '-loglevel', 'error']
    for s in srcs: cmd += ['-i', s]
    delays = '0:0|90:90|210:210'
    cmd += ['-filter_complex',
            f'[0:a]adelay=0|0,volume=0.95[a0];[1:a]adelay=110|110,volume=0.8,asetrate=44100*0.97,aresample=44100[a1];'
            f'[2:a]adelay=235|235,volume=0.8,asetrate=44100*1.04,aresample=44100[a2];'
            f'[a0][a1][a2]amix=inputs=3:duration=longest,acompressor=threshold=-16dB:ratio=3,apad=whole_dur=0.4[out]',
            '-map', '[out]', '-ac', '1', '-ar', '44100', '-b:a', '64k', dst]
    subprocess.run(cmd, check=True)

def duration_of(path):
    out = subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path])
    return round(float(out.decode().strip()), 2)

def one_job(item):
    cid, vk, text, ctx = item
    dst = os.path.join(OUT_DIR, cid + '.mp3')
    if os.path.exists(dst) and os.path.getsize(dst) > 800:
        return (cid, vk, text, ctx, duration_of(dst))
    cast = VOICE_CAST[vk]
    try:
        if vk == 'foule':
            voices = ['ohItIVrXTBI80RrUECOD', '6vTyAgAT8PncODBcLjRf', 'z7CsRcSt1mjWPk2rlNTR']
            raws = []
            for i, vid in enumerate(voices):
                raw = os.path.join(RAW_DIR, f'{cid}_{i}.mp3')
                if not (os.path.exists(raw) and os.path.getsize(raw) > 500):
                    tts(text, vid, cast, raw)
                    time.sleep(0.3)
                raws.append(raw)
            convert_crowd(raws, dst)
        else:
            raw = os.path.join(RAW_DIR, cid + '.mp3')
            if not (os.path.exists(raw) and os.path.getsize(raw) > 500):
                try:
                    tts(text, cast['id'], cast, raw, 'eleven_v4')
                except Exception as e:
                    if '400' in str(e) or '422' in str(e):
                        tts(text, cast['id'], cast, raw, 'eleven_multilingual_v2')
                    else:
                        raise
                time.sleep(0.2)
            convert(raw, dst, vk)
    except Exception as e:
        print('FAILED', cid, repr(e), flush=True)
        raise
    print('OK', cid, flush=True)
    return (cid, vk, text, ctx, duration_of(dst))

def main():
    results = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        futs = {ex.submit(one_job, item): item for item in CATALOG}
        for fut in concurrent.futures.as_completed(futs):
            r = fut.result()
            results[r[0]] = r
    entries = []
    for cid, vk, text, ctx in CATALOG:
        d = results[cid]
        entries.append({
            'id': cid, 'character': vk, 'speaker': VOICE_CAST[vk]['label'],
            'text': text, 'audio': f'audio/voices/{cid}.mp3',
            'duration': d[4], 'context': ctx,
        })
    os.makedirs(os.path.join(ROOT, 'docs'), exist_ok=True)
    bundle = {
        'voices': entries,
        'levels': LEVEL_TITLES,
        'endings': ENDINGS,
        'choices': CHOICES,
    }
    for p in [os.path.join(ROOT, 'public/data/dialogues.json'), os.path.join(ROOT, 'docs/DIALOGUES.json')]:
        with open(p, 'w', encoding='utf-8') as f:
            json.dump(bundle, f, ensure_ascii=False, indent=2)
    lines = ['# Liste des dialogues — La Boucle : Le Cortège', '',
             'Toutes les voix sont pré-générées avec ElevenLabs et servies statiquement en MP3 64 kbps mono (aucun appel API en temps réel). Chaque réplique, objectif, transition, choix moral et fin est affichée en sous-titre en bas de l’écran pendant la lecture de son fichier audio.', '',
             f'Total : **{len(entries)} fichiers de voix**.', '']
    by_char = {}
    for e in entries:
        by_char.setdefault(e['speaker'], []).append(e)
    for sp, items in by_char.items():
        lines += [f'## {sp} ({len(items)} fichiers)', '', '| ID | Fichier audio | Durée | Réplique / texte exact | Contexte |', '|---|---|---|---|---|']
        for e in items:
            t = e['text'].replace('|', '/')
            c = e['context'].replace('|', '/')
            lines.append(f"| `{e['id']}` | `{e['audio']}` | {e['duration']} s | {t} | {c} |")
        lines.append('')
    open(os.path.join(ROOT, 'docs/DIALOGUES.md'), 'w', encoding='utf-8').write('\n'.join(lines))
    total_chars = sum(len(t) for _, _, t, _ in CATALOG)
    print('DONE voices:', len(entries), 'chars:', total_chars, flush=True)

if __name__ == '__main__':
    main()
