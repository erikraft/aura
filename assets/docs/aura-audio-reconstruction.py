import numpy as np
from scipy.io import wavfile

SR = 44100
BEAT = 2 / 3  # 1 unidade de x = 2/3 s (90 BPM), medido no áudio
N = int(36 * BEAT * SR)
x = np.arange(N) / SR / BEAT
t = x - 4
tau = np.mod(t, 4)
b = (np.floor(t / 4) % 4).astype(int)

s = [0, .75, 1.5, 2.5, 3, 3.5, 4]
M = ["...6666655563235", "5555555655566666", "6555555655532325", "5555655656532323"]
M = np.array([[np.nan if c == "." else int(c) for c in r] for r in M])
L = np.array([
    [-14] * 7 + [-7],
    [-6] * 6 + [-11] * 2,
    [-13] * 7 + [-6],
    [-7] * 6 + [-11, -13],
])
d = np.array([-26, -30, -25, -31])


def saw(y):
    """y em semitons; NaN representa silêncio; y=12 -> 440 Hz."""
    on = ~np.isnan(y)
    f = 440 * 2 ** ((np.where(on, y, 0) - 12) / 12)
    ph = np.cumsum(f) / SR % 1
    dt = f / SR
    w = 2 * ph - 1

    # PolyBLEP para reduzir aliasing nos saltos do dente de serra.
    a = ph < dt
    z = ph[a] / dt[a]
    w[a] -= z + z - z * z - 1
    c = ph > 1 - dt
    z = (ph[c] - 1) / dt[c]
    w[c] -= z * z + z + z + 1

    env = np.convolve(on.astype(float), np.ones(90) / 90, "same")
    return w * env * on


def nan():
    return np.full(N, np.nan)


# 1. Intro
y = nan()
m = x < 3.95
xx = x[m]
y[m] = (
    11
    - 6.3 / (1 + np.exp(6.7 * (xx - .56)))
    + 15 * np.exp(-17 * xx)
    + 1.4 * np.exp(-400 * (xx - .33) ** 2)
)
mix = .35 * saw(y)

# 2. Acordes: seis notas por compasso; s contém sete marcos.
Kc = np.array([
    [10, 10, 10, 10, 10, 5],
    [6, 6, 6, 6, 13, 13],
    [11, 11, 11, 11, 11, 6],
    [5, 5, 5, 5, 13, 11],
])
for h in (0, 7, 12):
    y = nan()
    for k in range(6):
        u = tau - s[k]
        m = (t >= 0) & (u >= 0) & (u < min(.9, s[k + 1] - s[k] - .04))
        y[m] = Kc[b[m], k] + 5 * np.exp(-30 * u[m]) + h
    mix += .14 * saw(y)

# 3. Melodia
y = nan()
m = t >= 0
y[m] = M[b[m], np.floor(4 * tau[m]).astype(int)] + 12 * (t[m] < 16)
mix += .18 * saw(y)

# 4. Baixo / 808
y = nan()
m = (t >= 0) & (t < 15)
y[m] = L[b[m], np.floor(2 * tau[m]).astype(int)]
v = np.mod(x, 1)
late = t >= 16
a = late & (v < .27)
y[a] = 30 * np.exp(-12 * v[a]) + 24 * np.exp(-40 * v[a]) - 30
a = late & (v >= .3)
y[a] = d[b[a]] + 12 * ((np.floor(4 * tau[a]) == 9) & (t[a] < 28)) + 1.5 * np.sin(76 * np.pi * x[a])
for c, length in zip([0, 3.5, 4, 8, 11.75, 12, 14], [.3] * 6 + [.6]):
    y[(t < 30.75) & (t - 16 - c >= 0) & (t - 16 - c < length)] = np.nan
mix += .35 * saw(y)

# 5. Impactos
c = [-1, -.25, 0, 3.5, 4, 8, 11.75, 12, 14, 14.75, 15, 15.75]
y = nan()
for j, cj in enumerate(c):
    length = .3 if 0 <= cj < 14 else .6
    nxt = c[j + 1] if j + 1 < len(c) else 1e9
    w = x - 20 - cj
    m = (w >= 0) & (w < min(length, nxt - cj))
    y[m] = 47 * np.exp(-22 * w[m]) - 23 + 9 * np.exp(-12 * w[m]) * np.sin(320 * np.pi * x[m])
mix += .45 * saw(y)

# 6. Percussão
y = nan()
fr = np.mod(t, 1)
a = (t >= 16) & (fr >= .06) & (fr < .27)
y[a] = 9.7 + 90 * fr[a] ** 2
a = (t >= 16) & (fr >= .5) & (fr < .72)
y[a] = 38 + 9 * np.sin(700 * np.pi * t[a])
mix += .2 * saw(y)

mix = np.tanh(1.3 * mix)
mix *= .9 / np.abs(mix).max()
wavfile.write("reconstrucao.wav", SR, (mix * 32767).astype(np.int16))
