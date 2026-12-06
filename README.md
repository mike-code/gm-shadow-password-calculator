# GM Shadow Password Calculator

A dependency-free, offline single-page app for GM Delco **shadow / boot
passwords**, family security status, public verification pairs and flash
checksum calculations. Open `index.html` directly, or serve the directory as
static files; no installation, build step or network access is required.

The runtime family registry is `ShadowCalc.families` in `calc.js`. Both the
dropdown and result panel consume it; a shared processor does **not** imply
that two families share a password formula.

| Family | MCU / memory evidence | Rule status and input |
| --- | --- | --- |
| **E39 / E39A** | MPC5566; internal flash and separate shadow | **Confirmed**; serial |
| **E98** | MPC5674F; 4 MiB main flash and 16 KiB separate shadow | **Candidate**; serial; all four public pairs match, only `x=9` remains extrapolated |
| **E84** | MPC5676; internal flash and separate shadow | **Partial**; serial + DataMatrix time; digit K uncertain |
| E35 | Shadow password reported; MCU/map not verified here | Unsolved |
| E37 | Shadow password reported; M58BW016DB is a flash reference, not an MCU identification | Unsolved; verify hardware variant |
| E78 / E78A | MPC5566; internal flash and separate shadow | Unsolved |
| E80 / E81 / E82 | MPC5676; internal flash and separate shadow | Unsolved |
| E83 | MPC5565; internal flash and separate shadow | Unsolved |
| E92 / E92A | MPC5674; internal flash and separate shadow | Unsolved |
| E98A | MPC5674F; separate shadow; variant map not verified here | Unsolved; do not assume the E98 formula |
| E38 / E67 | Older external-flash generation, AM29BDD160GB / S29CD016 references; check actual part | No shadow password of the type calculated here |
| E90 / E93 / E99 | AES-style security reported; exact hardware/map not verified here | Not serial-derivable by this calculator |

Family status follows the [pcmhacking discussion](https://pcmhacking.net/forums/viewtopic.php?t=9370);
unverified hardware details are explicitly marked in the UI, not guessed.
“Regra resolvida” groups available calculations, including candidate/partial
ones; it does not upgrade their confidence. Unsupported families show facts
and limitations instead of an unusable serial form.

### Public pairs: test and tick

E98 includes four public serial/password pairs attributed to
[pcmhacking topic 9370](https://pcmhacking.net/forums/viewtopic.php?t=9370) and
[topic 9377](https://pcmhacking.net/forums/viewtopic.php?t=9377). “TESTAR”
loads the serial, runs the calculator and compares its result to the
published password. The checkbox records **your own verification**, not an
automatic hardware validation; the counter reports your checked pairs.

Marks use namespaced `localStorage` keys containing family, serial and
expected password. They survive reloads, including `file://` in browsers
that allow local-file storage. Moving the file, changing browser/profile,
clearing site data or storage restrictions can reset them. If storage is
blocked the UI explicitly says marks last only for the current session.
No public E39/E84 ECU pairs are supplied; the E39 test vectors are synthetic.

### Self-test

From the repository directory:

```sh
node test/selftest.js
```

Uses only Node's built-in assertions. Covers the original E39/E84 behavior,
the four public E98 pairs, all 100 E98 digit pairs, registry integrity and
the checksum conventions documented below.

Everything runs client-side. Nothing you type is uploaded or logged — the page
makes no network requests. It exists so you can recover a password for a module
**you own** (e.g. to un-brick after a failed flash).

> ⚠️ **These algorithms are reverse-engineered attempts and may contain
> mistakes.** They were derived by observing a limited set of label ↔ password
> pairs and by reading disassembly; they have not been exhaustively validated
> across every serial. Verify a result before you rely on it, and — for E84 —
> expect the tool to sometimes hand back more than one candidate.

## The algorithms (pseudocode)

Reconstructions only — see the warning above. The original private corpus
is not reproduced; only the separately attributed public E98 pairs are shipped.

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

# XHIGH: low nibble of each pair's first byte.
# Equivalent lookup over digits 0..9 is: C C C C D D B B E E
function XHIGH(d):
    b3 ← bit 3 of d;  b2 ← bit 2 of d;  b1 ← bit 1 of d
    c  ← b2 AND b1                                    # "correction"
    return 0x8 OR ((1 XOR c) << 2) OR ((b3 OR c) << 1) OR b2
```

Only `x = 9` remains unobserved in the public corpus and triggers the
extrapolation warning. `y = 6`, originally marked unobserved, is corroborated
by the real serial endings `26263323` and `46780722`. The byte-generation
formula is unchanged; only that outdated warning was corrected.

The nibble map also reads as linear once the pairs are written out: `XHIGH`
depends only on `x >> 1` (the table over `x >> 1 = 0..4` is `C C D B E`, so the
low bit of `x` never matters), `byte1`'s high nibble is `(4x + 3) & 0xF` — a
period-4 function of `x`, i.e. it depends only on `x & 3` — and `yv = 4y + 6`
splits into `H(y) = (4y + 6) & 0xF` (period 4 in `y`) plus `T(y) = 5 + ((y + 1)
>> 2)`, which depends only on `y >> 2`. That matches kostia111's observation on
[topic 9377](https://pcmhacking.net/forums/viewtopic.php?t=9377) that the
distribution is linear apart from one corrected condition. It is a restatement
of the same map, not a new rule: all four public pairs still come out identical.

For MPC5674F the 64-bit serial-boot password is at
`0x00FFFDD8–0x00FFFDDF` within the separate 16 KiB shadow block
`0x00FFC000–0x00FFFFFF`, **not** within the 4 MiB main flash
`0x00000000–0x003FFFFF`. The censorship word is at `0x00FFFDE0`.
Factory defaults are `FEEDFACECAFEBEEF` and `55AA55AA` respectively;
they are not per-unit calculated passwords. See
[MPC5674FRM](https://www.nxp.com/docs/en/reference-manual/MPC5674FRM.pdf)
§1.2.6.11/§8.5 and [AN3787](https://www.nxp.com/docs/en/application-note/AN3787.pdf).
Do not use that map for a different MCU without checking its manual.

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

## Flash checksum helper

The helper is read-only: select a local **binary** file or paste hex bytes,
select half-open file-offset ranges `[start, endExclusive)`, and explicitly
exclude checksum fields or other regions required by the actual OS layout.
It reports the raw modular sum, its two's complement, effective ranges,
excluded bytes and BE/LE storage bytes. Decimal and `0x` offsets are accepted.
It does not parse Motorola S-record text, infer a layout, repair a file, or
claim that a matching additive checksum validates CVN/CRC or signatures.

### Conventions are not interchangeable

| Selection | Calculation | Applicability |
| --- | --- | --- |
| Bytes, 16-bit accumulator | `sum(bytes) mod 65536` | Generic byte-sum convention; **not** the documented E98 segment checksum |
| Bytes, 32-bit accumulator | `sum(bytes) mod 2^32` | Generic diagnostic sum; not a universal GM flash checksum |
| 16-bit BE words, 16-bit accumulator | `sum((b0 << 8) + b1) mod 65536`; stored value `(-sum) mod 65536` | Documented E98 convention below |
| LE words / 32-bit words or accumulator | Same modular addition with the selected operand interpretation | Manual/diagnostic modes only; confirm the target specification |

The byte-sum convention is real but belongs to different layouts:
the [older Delco DAC/Lanos example](https://pcmhacking.net/forums/viewtopic.php?t=7271)
sums bytes from offset `0x000004` through EOF and stores a direct 16-bit
sum at `0x000002` (that post does not specify storage endianness).
The [Multec S worked procedure](https://pcmhacking.net/forums/viewtopic.php?t=5530)
uses HxD Checksum-16 over `[0x003808,0x010000)` and reports stored bytes
`E8 2B` at `0x003806`. Those are source-reported examples, not E98 presets.
[P01/P59](https://pcmhacking.net/forums/viewtopic.php?t=6608) instead use
the BE word16/two's-complement convention over layout-specific ranges.
[Related E92 extra sums](https://github.com/PcmHammer/PcmHammer/blob/a09d2aa4bdfcabb8608a9d058317ed6224929529/Apps/PcmLibrary/Misc/FileValidator.cs#L1933-L1947)
can accumulate **16-bit words into 32 bits**; this is supported separately
from 32-bit operands, but no universal E98 32-bit requirement is claimed.

Tool distinctions:

- **PCM Hammer** publishes the word-sum and separate CVN implementations.
- **TunerPro** relies on the matching XDF/native checksum or plug-in;
  its [GM plug-in author](https://pcmhacking.net/forums/viewtopic.php?t=6736)
  distinguishes E38 SUM from CRC and explains segment-dependent coverage.
- **EFILive** documents checksum updates on save and explicit
  [`_efiUpdateChecksums`](https://content.efilive.com/documents/EFILive%20Command%20Line%20Reference.pdf),
  but not a universal arithmetic/range convention for all controllers.
- **HP Tuners VCM Suite** documents
  [checksum/definition validation errors](https://support.hptuners.com/support/solutions/articles/153000064256-definition-failed-to-load-validate-checksum-failed),
  not a universal raw-BIN byte-sum prescription. Neither commercial tool
  can honestly be assigned “B16 everywhere” or “B32 everywhere” from these sources.

Motorola [S-record checksums](https://srecord.sourceforge.net/man/man5/srec_motorola.5.html)
are a separate **8-bit one's complement per textual record**, over its count,
address and payload bytes. They are not appended to the decoded BIN. This
helper accepts raw binary/hex bytes, not S-record records.

Operand endianness changes how bytes are **summed**. Storage endianness
changes how the final number is **written**; the helper displays both storage
orders, without writing either. Word ranges/exclusions must align to operand
width and may not overlap. No padding or byte concatenation across holes is
performed. Bytes are read directly from the supplied `Uint8Array`.

For an additive word checksum, exclude the existing stored checksum to
calculate its replacement. Including a correct stored two's-complement
checksum normally gives a total of zero. Excluding two bytes does **not**
make a byte-sum algorithm equivalent to a word-sum algorithm.

### Published GM implementation and empirical E98 cross-check

[PcmHammer / PcmLibrary `E98Layout`](https://github.com/PcmHammer/PcmHammer/blob/a09d2aa4bdfcabb8608a9d058317ed6224929529/Apps/PcmLibrary/Misc/FileValidator.cs#L1686)
and its [checksum calculation](https://github.com/PcmHammer/PcmHammer/blob/a09d2aa4bdfcabb8608a9d058317ed6224929529/Apps/PcmLibrary/Misc/FileValidator.cs#L1933)
document per-segment **big-endian 16-bit word sums** with an excluded stored
two's-complement word. Segment ranges come from layout metadata, not a
universal “last bytes of flash” rule. Additional CVN CRC checking is separate.

The supplied `FLASH S10 E98 CFZ5G25.bin` is 4,194,304 bytes, SHA-256
`9b66ada9cdc5a496b7ff74aaa21a060fc84847c06761655fc8b955d6323dd59e`.
Research cross-checks on this image (not distributed with the app):

| Input ranges, end exclusive | Excluded | Mode | Raw sum | Two's complement / stored |
| --- | --- | --- | --- | --- |
| `[0x080000,0x082A00)` | `[0x080000,0x080002)` | BE word16, mod 65536 | `0B93` | `F46D`, stored BE at `0x080000` |
| `[0x020000,0x080000)`, `[0x180000,0x400000)` | `[0x020010,0x020012)` | BE word16, mod 65536 | `70A2` | `8F5E`, stored BE at `0x020010` |
| Whole file | None | Byte sum, mod 65536 | `ECFF` | Diagnostic only |
| Whole file | None | Byte sum, mod 2^32 | `195CECFF` | Diagnostic only |
| Whole file | None | BE word16, mod 65536 | `08DD` | Includes mutable NVRAM |
| Whole file | `[0x010000,0x020000)` | BE word16, mod 65536 | `0000` | Correct segment checksum words included |

“EXEMPLO E98” fills the first segment's settings; you must select the
corresponding BIN. These offsets are a verified **example**, not a promise
for every E98 OS. The final four bytes of this image are `FFFFFFFF`, not a
trailing checksum. Never guess exclusions or apply a whole-file sum as a
calibration fix.

Independent re-derivation on the same image found the layout richer than a
single checksum: **six** logical segments each carry their own two's-complement
Sum word *and* their own CRC-16 CVN, and all twelve fields reproduce exactly.
Segment coverage is read from pointer tables inside the file, not assumed:

| Segment | Sum stored at | Ranges summed (end exclusive) | Raw sum | Stored = −sum |
| --- | --- | --- | --- | --- |
| OS | `0x020010` | `[0x020000,0x020010)` `[0x020012,0x080000)` `[0x180000,0x400000)` | `70A2` | `8F5E` |
| System | `0x080000` | `[0x080002,0x082A00)` | `0B93` | `F46D` |
| Fuel | `0x082A00` | `[0x082A02,0x084D00)` | `F0F2` | `0F0E` |
| Speedo | `0x084D00` | `[0x084D02,0x086500)` | `A73C` | `58C4` |
| EngineDiag | `0x086500` | `[0x086502,0x09BE00)` | `70E4` | `8F1C` |
| Engine | `0x09BE00` | `[0x09BE02,0x180000)` | `5084` | `AF7C` |

The calibration Sum ranges start two bytes into the segment, skipping the
stored Sum word; its own CVN word stays included. The CRC side uses reflected
polynomial `0xA001`, init `0x0000`, no final XOR, and the result is byte-swapped
before comparison — the raw CRC is effectively little-endian while Sums and
pointers are big-endian. That is why one "big-endian checksum" label cannot
describe the whole file.

Pure CommonJS/browser API:

```js
const result = ShadowCalc.additiveChecksum(bytes, {
  ranges: [[0x080000, 0x082A00]],
  exclude: [[0x080000, 0x080002]],
  wordBits: 16,
  bits: 16,
  endian: "be"
});
// result.sumHex, result.twosComplementHex, result.includedRanges,
// result.excludedRanges, result.storageBE, result.storageLE
```
