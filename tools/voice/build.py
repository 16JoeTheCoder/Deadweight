#!/usr/bin/env python3
"""Robot voice lines: Kokoro-82M speech, a robot filter, one mp3 sprite per voice and voices.json.
usage: build.py MODEL_DIR   (holds kokoro-v1.0.fp16.onnx and voices-v1.0.bin)"""
import json, subprocess, sys, zlib
from pathlib import Path
import numpy as np
from kokoro_onnx import Kokoro

# After a run: node tools/late.mjs, which moves the files to where the game fetches them.
OUT = Path(__file__).resolve().parents[2] / 'client/public/assets/voice'
R = 24000
SYNC, GAP, LONGEST = 0.05, 0.12, 1.55

THINGS = ['runner', 'leaper', 'trawler', 'yoke', 'landslide', 'horde', 'raider', 'truck', 'stop', 'core', 'here', 'help', 'left', 'right', 'ahead', 'behind']
EVENTS = ['down', 'pod', 'landed', 'junkbody', 'rebuilt', 'thanks', 'reload', 'engine', 'tyre', 'fire', 'fuel', 'checkpoint', 'allheads', 'caught', 'thrown', 'win', 'lose']

# Kokoro voice, speed, pitch, then the robot filter: ring (Hz, amount), comb (ms, amount), flanger amount,
# bits, drive, wobble (nervous shake of the pitch), click pitch.
VOICES = [
    dict(name='veteran', kokoro='am_michael', speed=1.02, pitch=0.86, ring=(48, 0.16), comb=(4.1, 0.28), flange=0.0, bits=9, drive=1.6, wobble=0.0, click=900),
    dict(name='rookie', kokoro='af_bella', speed=1.08, pitch=1.12, ring=(70, 0.12), comb=(2.2, 0.18), flange=0.25, bits=10, drive=1.0, wobble=0.0, click=1900),
    dict(name='nervous', kokoro='am_puck', speed=1.18, pitch=1.22, ring=(85, 0.12), comb=(1.6, 0.22), flange=0.15, bits=9, drive=1.0, wobble=0.035, click=2400),
    dict(name='showoff', kokoro='am_fenrir', speed=1.02, pitch=0.98, ring=(60, 0.10), comb=(3.0, 0.20), flange=0.35, bits=10, drive=1.4, wobble=0.0, click=1500),
    dict(name='polite', kokoro='bf_emma', speed=0.98, pitch=1.0, ring=(110, 0.30), comb=(6.0, 0.35), flange=0.0, bits=11, drive=1.0, wobble=0.0, click=1200),
    dict(name='mechanic', kokoro='bm_george', speed=1.0, pitch=0.80, ring=(34, 0.28), comb=(5.2, 0.25), flange=0.1, bits=8, drive=2.4, wobble=0.0, click=650),
]

# Things and directions have one line; events have two. Order of columns = order of VOICES.
LINES = {
    'runner':    ['Runner.', 'Runner!', 'R-runner!', 'Runner. Mine!', 'A runner.', 'Damn runner.'],
    'leaper':    ['Leaper.', 'Ooh, leaper!', 'Leaper! Leaper!', 'Leaper. Watch me.', 'A leaper.', 'Leaper. Great.'],
    'trawler':   ['Trawler.', 'Trawler!', 'T-trawler!', 'Big trawler!', 'A trawler.', 'Stupid trawler.'],
    'yoke':      ['Yoke.', 'A yoke!', 'Oh no, yoke!', 'Yoke. Easy.', 'A yoke.', 'Ugh, a yoke.'],
    'landslide': ['Landslide.', 'Whoa, landslide!', 'L-landslide!', 'Landslide! Finally!', 'A landslide.', 'Landslide. Typical.'],
    'horde':     ['Horde.', 'Big crowd!', 'So many!', 'My fans!', 'A large group.', 'Whole mob.'],
    'raider':    ['Raider.', 'Raider!', 'R-raider!', 'Raider. Amateur.', 'A raider.', 'Raider. Figures.'],
    'truck':     ['Truck.', 'A truck!', 'Truck! Truck!', 'Nice truck.', 'A truck.', 'That truck.'],
    'stop':      ['Hold up.', 'Stop stop!', 'Stop! Please!', 'Stop. Watch this.', 'Please stop.', 'Hit the brakes.'],
    'core':      ['Core.', 'Ooh, a core!', 'A c-core!', 'My core!', 'A core.', 'Got a core.'],
    'here':      ['Here.', 'Over here!', 'H-here!', 'Look at me!', 'Here, please.', 'Over here.'],
    'help':      ['Need a hand.', 'Little help!', 'Help help help!', 'Assist my greatness!', 'Assistance, please.', 'Some help, already!'],
    'left':      ['Left.', 'Left!', 'Left!', 'Left!', 'Left side.', 'Left.'],
    'right':     ['Right.', 'Right!', 'Right!', 'Right!', 'Right side.', 'Right.'],
    'ahead':     ['Ahead.', 'Up ahead!', 'In front!', 'Dead ahead!', 'Ahead of us.', 'Up front.'],
    'behind':    ['Behind.', 'Behind us!', 'Behind me!', 'Behind you!', 'Behind us.', 'Out back.'],
    'down':      [('I am down.', 'Seen worse.'), ('Oopsie, down!', 'Floor time!'), ("I'm dying!", 'Not again!'), ('Impossible!', 'I slipped!'), ('I have fallen.', 'Pardon me, falling.'), ('Well, that broke.', 'There go my legs.')],
    'pod':       [('Head leaving.', 'Ejecting. Again.'), ('Head rocket!', 'I can fly!'), ('Eject eject eject!', "Don't miss!"), ('Watch me fly!', 'Behold, my head!'), ('Departing now.', 'Head departing.'), ('Stupid rocket.', 'Here goes nothing.')],
    'landed':    [('Landed.', 'Still in one.'), ('Nailed it!', 'Ta da!'), ('Am I alive?', 'Ow ow ow.'), ('Perfect landing.', 'Ten out of ten.'), ('I have arrived.', 'Arrival complete.'), ('Ow. My neck.', 'Rough ride.')],
    'junkbody':  [('Junk again.', "It'll do."), ('New junk body!', 'So shiny! Ish.'), ('Is that rust?', "This isn't mine!"), ('I deserve better.', 'Still gorgeous.'), ('This is adequate.', 'Lovely scrap, thanks.'), ('Who welded this?', 'Total garbage.')],
    'rebuilt':   [('Back in it.', 'Good as used.'), ("I'm back!", 'Legs! Hooray!'), ('All my parts?', 'Still shaking.'), ('The legend returns!', "Miss me?"), ('Repairs complete.', 'I feel restored.'), ('Finally. Proper work.', "Don't break it.")],
    'thanks':    [('Appreciated.', 'I owe you.'), ('Thanks, buddy!', "You're the best!"), ('Oh, thank you!', 'Bless your bolts!'), ("I'd have managed.", 'Fine. Thanks.'), ('Thank you kindly.', 'Most kind.'), ('Yeah, thanks.', 'About time. Thanks.')],
    'reload':    [('Reloading.', 'Fresh mag.'), ('Reloading!', 'More bullets!'), ('Empty! Empty!', 'Cover me, please!'), ('Stylish reload!', 'Watch this reload.'), ('Reloading, pardon me.', 'One moment, please.'), ('Hang on. Reloading.', 'Out. Obviously.')],
    'engine':    [('Engine is hurt.', 'Check the engine.'), ('Engine smoking!', 'Uh oh, engine!'), ('Engine! The engine!', "It's coughing!"), ('Not my engine!', 'Engine needs talent.'), ('The engine is unwell.', 'Engine requires care.'), ('My poor engine.', 'You broke it.')],
    'tyre':      [('Lost a tyre.', 'Flat tyre.'), ('Pop goes tyre!', 'Wobbly wheel!'), ('We popped one!', 'The wheel! Help!'), ('Three wheels? Easy.', 'Tyre gave up.'), ('A tyre is flat.', 'Tyre pressure: none.'), ('Another flat. Great.', 'Who hit that?')],
    'fire':      [('Fire. Put it out.', "We're burning."), ('Fire! Toasty!', 'Hot hot hot!'), ("We're on fire!", 'Fire! Fire!'), ("I'm too hot!", 'Fire. Not mine.'), ('There is a fire.', 'Excuse me, fire.'), ("Now it's burning.", 'Put that out!')],
    'fuel':      [('Fuel is low.', 'Running on fumes.'), ('Thirsty truck!', 'Need more juice!'), ("We're running dry!", 'No fuel? Seriously?'), ('Who drank it?', 'Fuel me up.'), ('Fuel is low.', 'Refuelling is advised.'), ('Tank is empty-ish.', 'Get some diesel.')],
    'checkpoint':[('Checkpoint. Good.', 'Made it this far.'), ('Checkpoint! Yay!', 'We did a bit!'), ("We're still alive?", 'Safe! For now!'), ('All thanks to me.', 'Checkpoint! Applause, please.'), ('Checkpoint reached.', 'Progress saved, friends.'), ('About time.', 'Finally, a break.')],
    'allheads':  [('All heads. Lovely.', 'Nobody has legs.'), ('Head party!', "We're all heads!"), ("Who's driving now?!", "We're just heads!"), ('My head looks best.', 'Follow my head.'), ('We are all heads.', 'A head count: all.'), ('Just heads. Perfect.', 'Now who welds?')],
    'caught':    [('Got you.', 'Good catch.'), ('Gotcha!', 'Nice catch!'), ('I caught it!', "Don't drop it!"), ('What a catch!', 'Catch of legends!'), ('Safely caught.', 'A fine catch.'), ('Got it. Heavy.', "Don't wriggle.")],
    'thrown':    [('Not again.', 'Easy, now.'), ('Wheee!', 'Yahoo!'), ('No no no!', 'Too high!'), ('Majestic!', 'Admire my arc!'), ('I am airborne.', 'Goodbye for now.'), ('Put me down!', 'I hate this.')],
    'win':       [('Job done.', 'We all walk. Mostly.'), ('We won!', 'Best day ever!'), ('We lived?!', 'Can we go home?'), ('You are welcome.', 'Flawless, obviously.'), ('Victory. Well done.', 'A splendid result.'), ('Done. Now fix everything.', 'Not bad, scrapheads.')],
    'lose':      [('That went badly.', 'Seen worse. Once.'), ('Aw, we lost.', 'Next time, team!'), ('I knew it!', 'Told you so!'), ('I blame you all.', 'Rigged. Clearly.'), ('We regret this.', 'Most unfortunate.'), ('Truck is scrap.', "I'm not fixing that.")],
}


def fft_shape(x, gain):
    n = len(x) * 2
    return np.fft.irfft(np.fft.rfft(x, n) * gain(np.fft.rfftfreq(n, 1 / R)), n)[:len(x)]


def band(x, lo=180, hi=5500):
    ramp = lambda u: 0.5 - 0.5 * np.cos(np.pi * np.clip(u, 0, 1))
    return fft_shape(x, lambda f: ramp((f - lo * 0.7) / (lo * 0.5)) * ramp((hi * 1.1 - f) / (hi * 0.18)))


def trim(x, db=-38):
    n = int(R * 0.008)
    e = np.sqrt(np.convolve(x * x, np.ones(n) / n, 'same'))
    on = np.flatnonzero(e > e.max() * 10 ** (db / 20))
    y = x[max(0, on[0] - int(R * 0.006)):on[-1] + int(R * 0.025)].copy()
    f = min(int(R * 0.008), len(y) // 2)
    y[:f] *= np.linspace(0, 1, f); y[-f:] *= np.linspace(1, 0, f)
    return y


def delayed(x, samples):
    """x read back `samples` earlier (a number or one per sample)."""
    i = np.arange(len(x))
    return np.interp(i - samples, i, x, left=0)


def robot(x, v):
    t = np.arange(len(x)) / R
    if v['wobble']:
        x = np.interp(np.arange(len(x)) + v['wobble'] * R / (2 * np.pi * 9) * np.sin(2 * np.pi * 9 * t), np.arange(len(x)), x)
    x = band(x)
    x /= np.abs(x).max()
    hz, a = v['ring']
    x = x * ((1 - a) + a * np.cos(2 * np.pi * hz * t))
    ms, g = v['comb']
    x = x + g * delayed(x, ms * R / 1000)
    if v['flange']:
        x = x + v['flange'] * delayed(x, R * (0.0025 + 0.0018 * np.sin(2 * np.pi * 0.9 * t)))
    x /= np.abs(x).max()
    x = np.tanh(x * v['drive']) / np.tanh(v['drive'])
    q = 2 ** (v['bits'] - 1)
    c = np.sign(x) * np.log1p(255 * np.abs(x)) / np.log(256)  # crushed on a mu-law scale, so quiet parts stay clear
    c = np.round(c * q) / q
    return band(np.sign(c) * np.expm1(np.abs(c) * np.log(256)) / 255)


def loudness(x):
    """RMS in dB of the voiced parts, with the ear's extra weight on the highs."""
    y = fft_shape(x, lambda f: 10 ** (4 / 20 * np.clip((f - 1000) / 1500, 0, 1)))
    n = int(R * 0.02)
    e = np.array([np.mean(y[i:i + n] ** 2) for i in range(0, max(1, len(y) - n), n)])
    return 10 * np.log10(e[e > e.max() * 0.03].mean())


def level(x, target=-17.0, top=0.8):
    y = x
    for _ in range(4):
        y = y * 10 ** ((target - loudness(y)) / 20)
        a, knee = np.abs(y), top * 0.6
        y = np.where(a > knee, np.sign(y) * (knee + (top - knee) * np.tanh((a - knee) / (top - knee))), y)
    return y


def click(v, seed, end):
    rng = np.random.default_rng(seed)
    t = np.arange(int(R * (0.022 if end else 0.016))) / R
    y = (rng.uniform(-1, 1, len(t)) * 0.6 + np.sin(2 * np.pi * v['click'] * t)) * np.exp(-t * 260)
    y = band(y, 500, 5000)
    y[:12] *= np.linspace(0, 1, 12); y[-40:] *= np.linspace(1, 0, 40)
    return y / np.abs(y).max() * 0.2


def line(tts, v, text, seed):
    speed = v['speed']
    for _ in range(5):
        s, rate = tts.create(text, voice=v['kokoro'], speed=float(np.clip(speed / v['pitch'], 0.6, 1.9)), lang='en-gb' if v['kokoro'][0] == 'b' else 'en-us')
        assert rate == R
        s = trim(np.asarray(s, np.float64))
        s = np.interp(np.arange(0, len(s) - 1, v['pitch']), np.arange(len(s)), s)
        y = trim(robot(s, v))
        a, b = click(v, seed, False), click(v, seed + 1, True)
        total = (len(a) + len(y) + len(b)) / R
        if total <= LONGEST:
            return np.concatenate([a, level(y), b])
        speed *= total / LONGEST * 1.04
    raise SystemExit(f"too long: {v['name']} {text!r} {total:.2f} s")


def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'f32le', '-ac', '1', '-ar', str(R), '-'], check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)


def main():
    model = Path(sys.argv[1])
    tts = Kokoro(str(model / 'kokoro-v1.0.fp16.onnx'), str(model / 'voices-v1.0.bin'))
    OUT.mkdir(parents=True, exist_ok=True)
    table, bad, total = {'sync': SYNC, 'voices': []}, [], 0
    for i, v in enumerate(VOICES):
        sync = np.zeros(int(R * (SYNC + GAP)))
        sync[int(R * SYNC):int(R * SYNC) + 24] = 0.7 * np.sin(2 * np.pi * 3000 * np.arange(24) / R + np.pi / 2)
        parts, at, keys, texts = [sync], len(sync), {}, []
        for key in THINGS + EVENTS:
            said = LINES[key][i]
            for n, text in enumerate([said] if key in THINGS else said):
                assert len(text.split()) <= 5, text
                y = line(tts, v, text, zlib.crc32(f'{i} {key} {n}'.encode()))
                keys.setdefault(key, []).append([round(at / R, 4), round(len(y) / R, 4)])
                texts.append((key, text))
                parts += [y, np.zeros(int(R * GAP))]
                at += len(y) + int(R * GAP)
        path = OUT / f"{i}-{v['name']}.mp3"
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(R), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '40k', '-map_metadata', '-1', str(path)],
                       input=np.concatenate(parts).astype(np.float32).tobytes(), check=True)
        table['voices'].append({'file': path.name, 'keys': keys})
        # Check what was written, not what was meant.
        d = decode(path)
        shift = np.flatnonzero(np.abs(d) > 0.2)[0] / R - SYNC
        print(f"\n== {path.name}  {path.stat().st_size} bytes, sync shift {shift * 1000:.1f} ms")
        total += path.stat().st_size
        clips = [c for k in THINGS + EVENTS for c in keys[k]]
        for (key, text), (s, ln) in zip(texts, clips):
            c = d[int(round((s + shift) * R)):int(round((s + shift + ln) * R))]
            peak, loud = np.abs(c).max(), loudness(c)
            flag = ' !' if ln > 1.6 or peak >= 0.99 or loud < -22 or loud > -14 else ''
            if flag: bad.append((v['name'], key, text))
            print(f'{key:10} {ln:.2f} s  peak {20 * np.log10(peak):5.1f} dB  loud {loud:5.1f} dB  {text}{flag}')
    (OUT / 'voices.json').write_text(json.dumps(table, separators=(',', ':')))
    total += (OUT / 'voices.json').stat().st_size
    print(f'\ntotal {total} bytes; flagged {len(bad)}: {bad}')


if __name__ == '__main__':
    main()
