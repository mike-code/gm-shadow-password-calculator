/*
 * selftest.js — structural sanity checks for calc.js.
 *
 * The original reverse-engineering corpus remains private. The E39 vectors
 * below are synthetic and prove arithmetic only, not ECU data. The registry's
 * E98 vectors are separately published forum samples, with source attribution.
 */
const assert = require("assert");
const C = require("../calc.js");

let checks = 0;
const ok = (cond, msg) => {
  assert.ok(cond, msg);
  checks++;
};

// ---- E39/E39A: synthetic arithmetic vectors -------------------------------
// even index -> (2d - 7) & 0xff, odd index -> (2d + 15) & 0xff.
ok(C.calculateE39("00000000").password === "F90FF90FF90FF90F", "E39 zeros");
ok(C.calculateE39("12345678").password === "FB13FF17031B071F", "E39 ramp");
// Uses only the last 8 digits of a longer serial.
ok(
  C.calculateE39("XYZ00000000").password === "F90FF90FF90FF90F",
  "E39 last-8"
);
assert.throws(() => C.calculateE39("12"), "E39 rejects short serial");
checks++;

// ---- E98: structural checks and corroborated branches ---------------------
{
  const r = C.calculateE98("00000000");
  ok(/^[0-9A-F]{16}$/.test(r.password), "E98 emits 16 hex chars");
  ok(r.extrapolated === false, "E98 all-zero is not flagged extrapolated");
  ok(C.calculateE98("00000006").extrapolated === false, "E98 y=6 is corroborated");
  ok(C.calculateE98("90000000").extrapolated === true, "E98 flags x=9");
}

// ---- E84: structural decode + K-candidate machinery -----------------------
{
  // Synthetic label: PP=10 YY=20 DDD=001 Q=0 AAKX CCC=005 S=5.
  const serial = "10200010AAKX0055";
  const f = C.parseE84(serial);
  ok(f.ccc === "005", "E84 copies counter CCC");
  ok(f.ddmmyy === "010120", "E84 decodes YYDDD -> DDMMYY (day 1 of 2020)");

  const kc = C.e84KCandidates(f);
  ok(typeof kc.suffix_carry_c1 === "number", "E84 K rule present");

  const r = C.calculateE84(serial, "123456");
  ok(r.hhmmss === "123456", "E84 takes bare hhmmss");
  ok(r.candidates.length >= 1, "E84 yields at least one candidate");
  ok(
    r.candidates.every((c) => /^[0-9]{16}$/.test(c.password)),
    "E84 passwords are 16 BCD digits"
  );
  ok(
    r.candidates.some((c) => c.recommended),
    "E84 marks a recommended candidate"
  );
  // The recommended candidate must carry the solid fields verbatim.
  const rec = r.candidates.find((c) => c.recommended);
  ok(rec.password.slice(0, 3) === "005", "E84 password starts with CCC");
  ok(rec.password.slice(4, 10) === "010120", "E84 password carries DDMMYY");
  ok(rec.password.slice(10) === "123456", "E84 password carries hhmmss");

  // DataMatrix "T...hhmmss" extraction (trailing 6 of the T build-record).
  ok(C.extractHhmmss("A1B2T031471638182342") === "182342", "E84 T-field time");

  // Leap-year ordinal boundary (PP=10 YY=20 DDD=366 Q=9).
  ok(
    C.parseE84("10203669AAKX0000").ddmmyy === "311220",
    "E84 day 366 = 31 Dec (2020 leap)"
  );
  assert.throws(
    () => C.parseE84("10213669AAKX0000"),
    "E84 rejects day 366 in a non-leap year"
  );
  checks++;

  assert.throws(() => C.parseE84("10200010ZZZZ0055"), "E84 requires AAKX");
  checks++;
}

// ---- Registry: usable rules, public corpus and honest unsupported states ---
{
  const ids = new Set();
  const statuses = new Set(["confirmed", "candidate", "partial", "unsolved", "none", "aes"]);
  for (const family of C.families) {
    ok(!ids.has(family.id), `${family.id} has a unique selection id`);
    ids.add(family.id);
    ok(statuses.has(family.status), `${family.id} has a recognized status`);
    ok(family.name && family.mcu && family.memory && family.hint, `${family.id} exposes its hardware facts and limitations`);
    const solved = ["confirmed", "candidate", "partial"].includes(family.status);
    ok((typeof family.calculate === "function") === solved, `${family.id} only offers a supported calculator`);
    ok(solved ? family.inputs.length > 0 : family.inputs.length === 0, `${family.id} requests only usable inputs`);
    ok(!family.label || require("fs").existsSync(require("path").join(__dirname, "..", family.label)), `${family.id} label exists`);
    for (const vector of family.vectors) {
      const result = family.calculate(...family.inputs.map((input) => vector[input.id]));
      ok(result.password === vector.password, `${family.id} published vector ${vector.serial}`);
      ok(family.calculate(vector.serial.slice(-8)).password === vector.password, `${family.id} vector uses last eight digits`);
      ok(/^https:\/\//.test(vector.url) && vector.source, `${family.id} vector has provenance`);
    }
  }
  ok(C.families.find((f) => f.id === "e98").vectors.length === 4, "E98 four independently published pairs retained");
  ok(C.families.find((f) => f.id === "e98a").status === "unsolved", "E98A does not inherit the E98 rule");
  ok(C.families.find((f) => f.id === "e38").status === "none", "E38 has no shadow-password calculation");
  ok(C.families.find((f) => f.id === "e93").status === "aes", "AES family is not treated as serial-derivable");
}

// All digit pairs retain distinct, BAM-compatible outputs.
{
  const pairs = new Set();
  for (let x = 0; x < 10; x++) {
    for (let y = 0; y < 10; y++) {
      const pair = C.calculateE98(`${x}${y}000000`).password.slice(0, 4);
      ok(!pairs.has(pair), `E98 pair ${x},${y} is injective`);
      pairs.add(pair);
      ok(pair !== "0000" && pair !== "FFFF", `E98 pair ${x},${y} meets BAM halfword constraint`);
    }
  }
}

// ---- Additive checksums: explicit operands, modulo, storage and exclusions --
{
  const bytes = Uint8Array.from([0x12, 0x34, 0x56, 0x78]);
  const be = C.additiveChecksum(bytes);
  ok(be.sumHex === "68AC" && be.twosComplementHex === "9754", "BE word16 sum and two's complement");
  ok(be.storageBE === "97 54" && be.storageLE === "54 97", "storage order is separate from operand order");
  const le = C.additiveChecksum(bytes, { endian: "le" });
  ok(le.sumHex === "AC68" && le.twosComplementHex === "5398", "LE word16 convention differs");
  ok(C.additiveChecksum(bytes, { wordBits: 8 }).sumHex === "0114", "byte sum is not word sum");
  ok(C.additiveChecksum(bytes, { wordBits: 32, bits: 32 }).sumHex === "12345678", "32-bit BE operand");
  ok(C.additiveChecksum(bytes, { wordBits: 32, bits: 32, endian: "le" }).sumHex === "78563412", "32-bit LE operand");
  ok(C.additiveChecksum(bytes, { wordBits: 32, bits: 32 }).twosComplementHex === "EDCBA988", "32-bit complement is unsigned");
  const corrected = Uint8Array.from([0x97, 0x54, ...bytes]);
  const excluded = C.additiveChecksum(corrected, { exclude: [[0, 2]] });
  ok(excluded.sumHex === "68AC" && excluded.twosComplementHex === "9754", "exclude stored checksum to calculate replacement");
  ok(excluded.includedBytes === 4 && excluded.excludedBytes === 2, "excluded bytes are reported");
  assert.deepStrictEqual(excluded.includedRanges, [[2, 6]]);
  checks++;
  ok(C.additiveChecksum(corrected).sumHex === "0000", "including correct BE checksum makes word sum zero");
  ok(C.additiveChecksum(Uint8Array.from([0xff, 0xff, 0, 2])).sumHex === "0001", "16-bit wraparound");
  ok(C.additiveChecksum(Uint8Array.from([0xff, 0xff, 0, 2]), { bits: 32 }).sumHex === "00010001", "16-bit operands with 32-bit accumulation preserve carry");
  ok(C.additiveChecksum(Uint8Array.from([255, 255, 255, 255, 0, 0, 0, 2]), { wordBits: 32, bits: 32 }).sumHex === "00000001", "32-bit wraparound");
  const byteWrap = new Uint8Array(258).fill(255);
  ok(C.additiveChecksum(byteWrap, { wordBits: 8 }).sumHex === "00FE", "byte sum wraps at 16 bits");
  ok(C.additiveChecksum(byteWrap, { wordBits: 8, bits: 32 }).sumHex === "000100FE", "byte sum supports 32-bit accumulator");
  const disjoint = C.additiveChecksum(corrected, { ranges: [[4, 6], [0, 2]] });
  ok(disjoint.sumHex === "EDCC" && disjoint.includedBytes === 4, "disjoint ranges are sorted without counting the gap");
  const hole = C.additiveChecksum(corrected, { exclude: [[2, 4]] });
  ok(hole.sumHex === "EDCC", "excluded middle word does not concatenate bytes");
  const allExcluded = C.additiveChecksum(bytes, { exclude: [[0, 4]] });
  ok(allExcluded.includedBytes === 0 && allExcluded.sumHex === "0000", "fully excluded range reports zero bytes");
  const view = Uint8Array.from([0xff, 0xff, ...bytes]).subarray(2);
  ok(C.additiveChecksum(view).sumHex === "68AC", "typed array byteOffset is respected");
  const crossing = C.additiveChecksum(corrected, { ranges: [[0, 2], [4, 6]], exclude: [[0, 6]] });
  ok(crossing.includedBytes === 0 && crossing.excludedBytes === 4, "exclusion crossing a gap only counts selected bytes");
  assert.deepStrictEqual(crossing.excludedRanges, [[0, 2], [4, 6]]);
  checks++;
  const outside = C.additiveChecksum(corrected, { ranges: [[2, 6]], exclude: [[0, 2]] });
  ok(outside.sumHex === "68AC" && outside.excludedBytes === 0, "exclusion outside coverage has no effect");
  for (const options of [
    { ranges: [[0, 5]] }, { ranges: [[0, 3]] }, { ranges: [[0, 4], [2, 4]] },
    { exclude: [[1, 2]] }, { ranges: [[-2, 2]] }, { ranges: [[2, 2]] },
    { exclude: [[0, 4], [2, 4]] }, { ranges: [] }, { bits: 8 }, { wordBits: 24 }, { endian: "native" },
  ]) {
    assert.throws(() => C.additiveChecksum(bytes, options), Error, "invalid checksum configuration is rejected");
    checks++;
  }
}

console.log(`selftest OK — ${checks} checks passed`);
