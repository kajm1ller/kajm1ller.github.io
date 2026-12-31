"""
Bakes media/crash/ (the recordings behind car crashes, js/game/crashAudio.js) from the USC / Sunset Editorial sound
effects library on archive.org (CC0): downloads the takes it needs into .cache/crash, cuts them, trims to the first
transient, evens out their loudness and writes mono MP3s plus clips.json.

    python tools/buildCrashSounds.py        (needs ffmpeg, numpy, scipy)
"""
import json, os, subprocess, tempfile, urllib.parse, urllib.request
import numpy as np
from scipy.io import wavfile
import scipy.signal as S

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE, OUT, R = os.path.join(ROOT, '.cache', 'crash'), os.path.join(ROOT, 'media', 'crash'), 44100
D, M = 'SSE_Library_DESTRUCTION/CRASH & DEBRIS/DESTRCrsh_', 'SSE_Library_METAL/'
SRC = {
    'heavy': D + 'Big heavy car crash_CS_USC.wav', 'glassy': D + 'Big auto car crash with glass_CS_USC.wav',
    'bits': D + 'Huge skid and good crash bits_CS_USC.wav', 'booth': D + 'Car hits two phone booths; metal & glass_CS_USC.wav',
    'short': 'SSE_Library_VEHICLES/CAR/VEHCar-CRASH_Heavy short car crash_CS_USC.wav',
    'fence': 'SSE_Library_VEHICLES/CAR/VEHCar-CRASH_Car in and run into metal fence_CS_USC.wav',
    'four': M + 'IMPACT/METLImpt_Car Crashes; four versions_CS_USC.wav', 'sweet': M + 'IMPACT/METLImpt_Car crash metal sweetener_CS_USC.wav',
    'swipe': M + 'IMPACT/METLImpt_Car crash sweetener; sideswiping fender_CS_USC.wav', 'hood': M + 'IMPACT/METLImpt_Man falling on car hood; foley_CS_USC.wav',
    'foley': M + 'IMPACT/METLImpt_Metal foley for car crash; much crunching_CS_USC.wav', 'fall': M + 'IMPACT/METLImpt_Metal objects hitting and fall_CS_USC.wav',
    'bump': M + 'CRASH & DEBRIS/METLCrsh_Two cars crash foley; good metallic bump_CS_USC.wav', 'small': M + 'CRASH & DEBRIS/METLCrsh_Small metal and glass objects fall onto hard_CS_USC.wav',
    'crusher': M + 'MISC/METLMisc-CAR CRUSHER_Car body crushed by machine; leaks and moans_CS_USC.wav', 'belly': M + 'MOVEMENT/METLMvmt_Car skids on its belly on cement; foley_CS_USC.wav',
    'win1': 'Red_Library_Crashes/R28-11-Glass Windows Break.wav', 'win2': 'Red_Library_Crashes/R28-12-Glass Windows Break.wav', 'win3': 'Red_Library_Crashes/R28-13-Glass Windows Smashed.wav',
    'skids': 'SSE_Library_VEHICLES/SKID/VEHSkid_Choice heavy car skids; medium distance;_CS_USC.wav',
}
# bank -> [(source, from, to)]
CLIPS = {
    'hard': [('short', .30, 2.5), ('bits', 7.40, 9.3), ('booth', 1.26, 2.8), ('four', .5, 3.2), ('four', 11.8, 14.5), ('heavy', .78, 2.45), ('glassy', .03, 3.6)],
    'mid': [('four', 15.45, 16.7), ('booth', 2.84, 3.7), ('booth', 3.70, 4.6), ('booth', 7.0, 8.0), ('bits', 6.62, 7.4), ('sweet', .46, 1.9), ('fence', 11.02, 12.4)],
    'bump': [('bump', .1, 1.35), ('swipe', .0, .9), ('swipe', 1.14, 2.1), ('hood', 5.1, 5.8), ('hood', 12.1, 12.8), ('foley', .02, .75)],
    'hood': [('hood', 7.5, 8.3), ('hood', 9.4, 10.2), ('hood', 21.8, 22.6), ('hood', 31.6, 32.4), ('hood', 40.7, 41.5)],
    'crunch': [('foley', 1.1, 2.9), ('foley', 3.3, 5.0), ('foley', 6.5, 8.2), ('crusher', 17.8, 19.4), ('crusher', 4.6, 7.2)],
    'debris': [('bits', 9.73, 11.2), ('small', .5, 2.7), ('fall', 3.1, 5.3), ('fall', .6, 2.9), ('bump', 1.4, 3.1)],
    'glass': [('win3', 8.52, 10.0), ('win3', 12.55, 13.9), ('win1', .62, 2.5), ('win1', 4.42, 6.2), ('win2', 3.9, 5.7)],
}
LOOPS = {'scrape': ('belly', 3.5, 7.6), 'skid': ('skids', 34.0, 36.9)}


def load(key):
    path = os.path.join(CACHE, key + '.wav')
    if not os.path.exists(path):
        os.makedirs(CACHE, exist_ok=True)
        req = urllib.request.Request('https://archive.org/download/' + urllib.parse.quote(SRC[key]), headers={'User-Agent': 'sound-build/1.0'})
        data = urllib.request.urlopen(req, timeout=180).read()
        with open(path, 'wb') as f: f.write(data)
    with tempfile.TemporaryDirectory() as t:
        w = os.path.join(t, 'a.wav')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', path, '-ac', '1', '-ar', str(R), '-c:a', 'pcm_s16le', w], check=True)
        return wavfile.read(w)[1].astype(np.float64) / 32768


def write(name, x):
    with tempfile.TemporaryDirectory() as t:
        w = os.path.join(t, 'a.wav')
        wavfile.write(w, R, (np.clip(x, -1, 1) * 32767).astype(np.int16))
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', w, '-c:a', 'libmp3lame', '-b:a', '112k', os.path.join(OUT, name + '.mp3')], check=True)


def clean(x):
    x = S.sosfiltfilt(S.butter(2, 35, 'high', fs=R, output='sos'), x)
    # old optical tracks stop at 6-10 kHz: lift what's up there a little
    hi = S.sosfiltfilt(S.butter(2, 3500, 'high', fs=R, output='sos'), x)
    return x + hi * 0.6


def level(x, want):
    """Loudest 120 ms to `want` rms, the peaks rounded off rather than clipped."""
    n = int(.12 * R)
    rms = np.sqrt(np.convolve(x * x, np.ones(n) / n, 'same').max())
    x = x * want / max(rms, 1e-6)
    return np.tanh(x * 1.05) / np.tanh(1.05) * .97


def main():
    os.makedirs(OUT, exist_ok=True)
    src, index = {}, {}
    get = lambda k: src.setdefault(k, None) if src.get(k) is not None else src.__setitem__(k, clean(load(k))) or src[k]
    for bank, takes in CLIPS.items():
        index[bank] = []
        for i, (k, a, b) in enumerate(takes):
            x = get(k)[int(a * R):int(b * R)].copy()
            env = np.convolve(np.abs(x), np.ones(64) / 64, 'same')
            on = int(np.argmax(env > env.max() * (.3 if bank not in ('debris', 'crunch') else .08)))   # start on the hit itself
            x = x[max(0, on - int(.004 * R)):]
            fi, fo = int(.003 * R), int(min(.45, len(x) / R * .35) * R)
            x[:fi] *= np.linspace(0, 1, fi)
            x[-fo:] *= np.linspace(1, 0, fo) ** 1.6
            x = level(x, {'hard': .34, 'mid': .32, 'bump': .28, 'hood': .3, 'crunch': .24, 'debris': .2, 'glass': .22}[bank])
            name = f'{bank}_{i + 1}'
            write(name, x)
            index[bank].append(name)
            print(f'{name:10s} {len(x) / R:5.2f} s  start {on / R * 1000:4.0f} ms')
    index['loops'] = {}
    for name, (k, a, b) in LOOPS.items():
        x = get(k)[int(a * R):int(b * R)].copy()
        # evened out, then made circular (its end faded into its start), with a run-in and run-out so MP3 padding is outside the loop
        n = int(.25 * R)
        env = np.sqrt(np.convolve(x * x, np.ones(n) / n, 'same')) + 1e-4
        x = x / env * .22
        f = int(.5 * R)
        k1 = np.sqrt(np.linspace(0, 1, f))
        body = x[f:].copy()
        body[-f:] = body[-f:] * k1[::-1] + x[:f] * k1
        p = int(.15 * R)
        y = np.tanh(np.concatenate([body[-p:], body, body[:p]]))
        write(name, y)
        index['loops'][name] = [.15, .15 + len(body) / R]
        print(name, index['loops'][name])
    with open(os.path.join(OUT, 'clips.json'), 'w', newline='\n') as f: json.dump(index, f, indent=1)


main()
