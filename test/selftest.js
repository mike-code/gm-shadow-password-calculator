/*
 * selftest.js — structural sanity checks for calc.js.
 *
 * NOTE: this intentionally contains NO real ECU serial / password pairs. The
 * corpus used to reverse-engineer the algorithms is kept private. The E39
 * vectors below are synthetic (all-zeros and a 1..8 ramp) and only prove the
 * arithmetic is wired up as intended; they are not ECU data.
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

// ---- E98: structural checks (no real vectors shipped) ---------------------
{
  const r = C.calculateE98("00000000");
  ok(/^[0-9A-F]{16}$/.test(r.password), "E98 emits 16 hex chars");
  ok(r.extrapolated === false, "E98 all-zero is not flagged extrapolated");
  ok(C.calculateE98("00000006").extrapolated === true, "E98 flags y=6");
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

console.log(`selftest OK — ${checks} checks passed`);
