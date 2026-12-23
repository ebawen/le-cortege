#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Génère musiques, chansons partisanes et SFX via ElevenLabs (pré-généré, idempotent)."""
import os, json, time, subprocess, urllib.request, urllib.error

ROOT = '/home/mohaz/projects/le-cortege'
M_DIR = os.path.join(ROOT, 'public/audio/music')
S_DIR = os.path.join(ROOT, 'public/audio/sfx')
RAW = '/tmp/cortege_audio_raw'
for d in (M_DIR, S_DIR, RAW): os.makedirs(d, exist_ok=True)

env = open('/home/mohaz/.hermes/profiles/ada/.env').read()
KEY = [l.split('=', 1)[1].strip().strip('"').strip("'") for l in env.splitlines() if l.startswith('ELEVENLABS_API_KEY=')][0]

SFX = [
    ('gaz', 4.0, 'Tear gas grenade hissing loudly on stone pavement, smoke sizzling, pressurized white noise, faint coughing'),
    ('mortier', 4.0, 'Firework mortar launch whoosh whistle then heavy muffled explosion boom and smoke echo in city street'),
    ('lbd', 2.5, 'Single loud rubber bullet launcher thud pop gunshot detonation followed by sharp impact on body, flash crack'),
    ('matraque', 2.0, 'Heavy baton strike dull thud on shield and body armor, sharp grunt of pain'),
    ('sirene', 5.0, 'French police van two-tone siren approaching through narrow city streets, distant ambulance siren echo'),
    ('radio', 3.0, 'Police walkie talkie squelch static burst with faint crackle and beep, no intelligible speech'),
    ('foule', 6.0, 'Angry protest crowd chanting indistinct muffled slogans, hundreds of footsteps marching, plastic bottles, whistles and horns'),
    ('vitre', 2.5, 'Window glass shattering loudly, shards breaking and falling onto cobblestones'),
    ('incendie', 5.0, 'Crackling fire burning trash and wooden barricade, roaring flames, sparks popping'),
    ('poubelle', 3.0, 'Metal trash bin being tipped over and dragged loudly on stone street, metallic clang and rattle'),
]

MUSIC = [
    ('niveau1', 35000, False, 'Tension montante, cinematic underground percussion, low cello pulse, sparse brass stabs, urban march buildup, determined and grounded, seamless loop, purely instrumental, no vocals'),
    ('niveau2', 35000, False, 'Urgence, suffocating tension, fast industrial heartbeat percussion, anxious strings ostinato, metallic hits, dissonant swells, tear gas panic atmosphere, no vocals, instrumental'),
    ('niveau3', 35000, False, 'Grave urban tension, deep pulsing bass, tolling bells, steady military-like drums, wide strings, bridge standoff atmosphere, building pressure, instrumental only'),
    ('niveau4', 35000, False, 'Chaos sonore, frenetic orchestral drums, aggressive brass clusters, distorted industrial percussion, intense staccato strings, high stakes confrontation, purely instrumental'),
    ('niveau5', 40000, False, 'Épique et tragique, heroic somber brass choir chords without words, monumental timpani, rising strings, solemn orchestral finale, massive cathartic crescendo, instrumental only'),
    ('chanson_on_est_la', 28000, False, 'Raw French protest street chant anthem, large mixed crowd singing and shouting rhythmically in French the exact words: "On est là ! On est là !", steady stomping marching boots and clapping, small brass band drums, repetitive simple folk rhythm, loopable'),
    ('chanson_la_rue_est_a_nous', 28000, False, 'Powerful French street demonstration choir singing in French: "La rue est à nous ! La rue est à nous !", marching drums, clapping, stomping feet on cobblestones, passionate working class chorus, steady tempo loop'),
    ('chanson_on_lache_rien', 28000, False, 'Defiant French protest crowd chant in French: "On lâche rien ! On lâche rien !", powerful collective voices, marching percussion, hand claps, tambourine, gritty realistic street recording vibe, loopable'),
    ('chanson_resistance', 28000, False, 'Defiant French crowd chant in French: "Résistance ! Résistance ! La rue est à nous !", strong choir shouting on marching drum beat, clapping and whistles, raw street anthem loop'),
    ('internationale', 38000, True, 'Solemn instrumental arrangement of The Internationale (L Internationale, Pierre Degeyter melody) played by brass band, trumpets, trombones, timpani and accordion, dignified slow march tempo, clearly recognizable melody, strictly instrumental, no vocals, no choir'),
    ('bella_ciao', 32000, True, 'Instrumental Italian folk melody Bella Ciao played on accordion, clarinet and acoustic guitar with marching rhythm, warm partisan folk band arrangement, clearly recognizable traditional tune, strictly instrumental, no singing, no vocals'),
]

def run_sfx(item):
    name, dur, prompt = item
    out = os.path.join(S_DIR, name + '.mp3')
    if not (os.path.exists(out) and os.path.getsize(out) > 500):
        raw = os.path.join(RAW, 'sfx_' + name + '.mp3')
        body = {'text': prompt, 'duration_seconds': dur, 'prompt_influence': 0.35}
        req = urllib.request.Request('https://api.elevenlabs.io/v1/sound-generation',
            data=json.dumps(body).encode(), headers={'xi-api-key': KEY, 'Content-Type': 'application/json'}, method='POST')
        b = urllib.request.urlopen(req, timeout=90).read()
        open(raw, 'wb').write(b)
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', raw, '-ac', '1', '-b:a', '64k', out], check=True)
    print('SFX OK', name, flush=True)

def run_music(item):
    name, ms, instr, prompt = item
    out = os.path.join(M_DIR, name + '.mp3')
    if not (os.path.exists(out) and os.path.getsize(out) > 5000):
        raw = os.path.join(RAW, 'mus_' + name + '.mp3')
        body = {'prompt': prompt, 'music_length_ms': ms}
        if instr: body['force_instrumental'] = True
        try:
            req = urllib.request.Request('https://api.elevenlabs.io/v1/music',
                data=json.dumps(body).encode(), headers={'xi-api-key': KEY, 'Content-Type': 'application/json'}, method='POST')
            b = urllib.request.urlopen(req, timeout=180).read()
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(20)
                req = urllib.request.Request('https://api.elevenlabs.io/v1/music',
                    data=json.dumps(body).encode(), headers={'xi-api-key': KEY, 'Content-Type': 'application/json'}, method='POST')
                b = urllib.request.urlopen(req, timeout=180).read()
            else:
                raise
        open(raw, 'wb').write(b)
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', raw, '-t', str(ms/1000.0), '-af', 'afade=t=out:st=%.2f:d=1.2' % (ms/1000.0 - 1.2), '-b:a', '64k', out], check=True)
    print('MUSIC OK', name, flush=True)

if __name__ == '__main__':
    for s in SFX: run_sfx(s)
    for m in MUSIC:
        for attempt in range(4):
            try:
                run_music(m)
                break
            except Exception as ex:
                print('MUSIC RETRY', m[0], repr(ex), flush=True)
                time.sleep(20)
        time.sleep(5)
    print('ALL MUSIC + SFX DONE', flush=True)
