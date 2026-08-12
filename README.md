# GM Shadow Password Calculator

A tiny, dependency-free single-page web app that reconstructs the **shadow /
boot password** for a handful of GM Delco engine-control modules from the
markings printed on the module label:

| Family | Input | Confidence |
| --- | --- | --- |
| **E39 / E39A** | serial | **Confirmed** — recovered from native code |
| **E98** | serial | **Candidate** — matches every sample seen, some digit values never observed |
| **E84** | serial **+ DataMatrix** | **Partial** — one digit uncertain, build-time read from the 2D barcode |

Everything runs client-side. Nothing you type is uploaded or logged — the page
makes no network requests. It exists so you can recover a password for a module
**you own** (e.g. to un-brick after a failed flash).

> ⚠️ **These algorithms are reverse-engineered attempts and may contain
> mistakes.** They were derived by observing a limited set of label ↔ password
> pairs and by reading disassembly; they have not been exhaustively validated
> across every serial. Verify a result before you rely on it, and — for E84 —
> expect the tool to sometimes hand back more than one candidate.

## The algorithms (pseudocode)

Reconstructions only — see the warning above. No real serials or passwords are
reproduced here.

### E39 / E39A

Uses the **last 8 decimal digits** of the serial. Each digit becomes one byte;
the password is those 8 bytes as 16 uppercase hex characters.

```
digits ← last 8 decimal digits of serial          # require exactly 8
for i, d in enumerate(digits):                     # i = 0..7
    if i is even:  byte ← (2*d - 7)  mod 256
    else:          byte ← (2*d + 15) mod 256
password ← hex(bytes).upper()                       # 16 hex chars
```

### E98

Also uses the **last 8 decimal digits**, but processes them as **four adjacent
`(x, y)` pairs**. Each pair emits two bytes through a small fixed nibble map.

```
digits ← last 8 decimal digits of serial
password_bytes ← []
for (x, y) in pairs(digits):                        # (d0,d1)(d2,d3)(d4,d5)(d6,d7)
    yv    ← 4*y + 6
    byte0 ← ((yv AND 0xF) << 4) OR XHIGH(x)
    byte1 ← (((4*x + 3) AND 0xF) << 4) OR (5 + (yv >> 4))
    append byte0, byte1
password ← hex(password_bytes).upper()              # 16 hex chars

# XHIGH: high nibble of each pair's first byte.
# Equivalent lookup over digits 0..9 is: C C C C D D B B E E
function XHIGH(d):
    b3 ← bit 3 of d;  b2 ← bit 2 of d;  b1 ← bit 1 of d
    c  ← b2 AND b1                                    # "correction"
    return 0x8 OR ((1 XOR c) << 2) OR ((b3 OR c) << 1) OR b2
```

Digit value `x = 9` and pair-position `y = 6` were never seen while deriving the
map, so results involving them are extrapolation; the app flags those.

### E84 — *candidate (build-stamp BCD)*

The E84 password is **not** a hash of the serial — it's a **packed-BCD
manufacturing stamp**: 16 decimal digits laid out as

```
CCC  K  DD MM YY  hh mm ss
└counter┘ └─date─┘ └─time─┘
```

Nine of the ten serial-derived digits are read straight off the label; the tenth
(`K`) is underdetermined, and the wall-clock time is on the DataMatrix.

```
# Label grammar: PP YY DDD Q AAKX CCC S   (16 chars; positions 9-12 == "AAKX")
parse serial into: YY, DDD (ordinal day), CCC (counter), S (suffix digit)

CCC     ← copied verbatim from the serial                     # solid
DDMMYY  ← calendar date of ordinal day DDD in year 20YY       # solid
hhmmss  ← 6-digit build time from the DataMatrix              # e.g. trailing
                                                               #   digits of the
                                                               #   "T…" record
K       ← uncertain 4th digit (see below)                      # underdetermined
password ← CCC ‖ K ‖ DDMMYY ‖ hhmmss                          # 16 BCD digits

# K readings that all fit the known units; the tool prefers the first and
# offers the rest as alternates:
c1 ← hundreds digit of CCC
K_recommended ← (S + 4*c1) mod 10      # copy of S, plus a carry on big counters
K_alt         ← S                       # plain copy of the suffix digit
```

Because `K` isn't pinned down, the app may return **two (or more) candidate
passwords** that differ only in that digit — try the recommended one first.

The `hhmmss` field is genuine build wall-clock time and cannot be computed from
the serial alone; paste the module's DataMatrix content (the app pulls the time
out of it) or type the six digits directly if you've already decoded them.
