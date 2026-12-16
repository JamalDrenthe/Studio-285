"""Independent measurement on exported 16 bit examples. Pass the review folder. Requires NumPy."""
import json
import sys
import wave
from pathlib import Path
import numpy as np

root = Path(sys.argv[1])
rate = 48000


def load(name):
    with wave.open(str(root / (name + '.wav')), 'rb') as source:
        assert source.getparams()[:3] == (2, 2, rate)
        return np.frombuffer(source.readframes(source.getnframes()), dtype='<i2').reshape(-1, 2)


def fundamental(data):
    size = 262144
    spectrum = np.abs(np.fft.rfft(data * np.hanning(len(data)), size))
    # These synthetic notes all have a strong fundamental between 170 and 380 Hz.
    lower = int(170 * size / rate)
    i = lower + np.argmax(spectrum[lower:int(380 * size / rate)])
    a, b, c = np.log(spectrum[i-1:i+2])
    return (i + 0.5 * (a-c) / (a-2*b+c)) * rate / size


rows = {}
audio = []
for title in ['Stem', 'Audio/NaturalLead', 'Audio/HardTune', 'Audio/FollowMIDI']:
    x = load(title)
    assert len(x) == rate * 4
    audio.append(x)
    hz = [fundamental(x[round(rate * (i*1.3+.24)):round(rate * (i*1.3+.58)), 0]) for i in range(3)]
    targets = [57, 62 if title.endswith('MIDI') else 60, 64]
    errors = 100 * (69 + 12*np.log2(np.array(hz) / 440) - targets)
    rows[title] = dict(hz=np.round(hz, 3).tolist(), cents=np.round(errors, 2).tolist(),
                       median_abs=round(float(np.median(np.abs(errors))), 2))
assert rows['Audio/HardTune']['median_abs'] <= 10
assert np.array_equal(audio[0][:int(rate*1.3)], audio[3][:int(rate*1.3)])
assert np.array_equal(audio[0][int(rate*2.6):], audio[3][int(rate*2.6):])
print(json.dumps(rows, indent=2))
(root / 'Audio' / 'spectrum.json').write_text(json.dumps(rows, indent=2))
with wave.open(str(root.parent / 'Luisterproef.wav'), 'wb') as output:
    output.setparams((2, 2, rate, 0, 'NONE', 'not compressed'))
    output.writeframes(np.concatenate(audio).tobytes())
