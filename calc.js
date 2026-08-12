/*
 * calc.js — GM Delco shadow / boot-password reconstructions.
 *
 * Faithful JavaScript port of the reference calculators. These are
 * REVERSE-ENGINEERED reconstructions and may contain mistakes:
 *
 *   - E39 / E39A : recovered from native code and confirmed. Treat as solid.
 *   - E98        : candidate construction, matches every sample seen so far but
 *                  a couple of digit values were never observed, so some inputs
 *                  are extrapolation.
 *   - E84        : the password is a packed-BCD build stamp. Nine of ten
 *                  serial-derived digits are structurally decoded; one digit (K)
 *                  is underdetermined, so the tool may hand back more than one
 *                  candidate. The clock time comes from the label's DataMatrix.
 *
 * Pure, dependency-free. Works as a browser global (window.ShadowCalc) and as a
 * CommonJS module (require('./calc.js')).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.ShadowCalc = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // ---- shared helpers -------------------------------------------------------

  function lastEightDecimal(serial) {
    const s = String(serial).trim();
    const short = s.length > 8 ? s.slice(-8) : s;
    if (!/^[0-9]{8}$/.test(short)) {
      throw new Error("Serial must end in exactly eight decimal digits.");
    }
    return [...short].map((c) => c.charCodeAt(0) - 48);
  }

  function toHexUpper(bytes) {
    return bytes
      .map((b) => (b & 0xff).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
  }

  const pad2 = (n) => String(n).padStart(2, "0");
  const mod10 = (n) => ((n % 10) + 10) % 10;

  // ---- E39 / E39A  (confirmed) ---------------------------------------------

  function calculateE39(serial) {
    const digits = lastEightDecimal(serial);
    const out = digits.map((d, i) => (2 * d + (i % 2 === 0 ? -7 : 15)) & 0xff);
    return { password: toHexUpper(out) };
  }

  // ---- E98  (candidate) -----------------------------------------------------

  // High nibble of the first byte of each pair. Table over digits 0..9 is
  // C C C C D D B B E E. Digit 9 (and pair-position y=6) were never observed.
  function e98XHigh(digit) {
    const bit3 = (digit >> 3) & 1;
    const bit2 = (digit >> 2) & 1;
    const bit1 = (digit >> 1) & 1;
    const correction = bit2 & bit1;
    return 0x8 | ((1 ^ correction) << 2) | ((bit3 | correction) << 1) | bit2;
  }

  function calculateE98(serial) {
    const digits = lastEightDecimal(serial);
    const out = [];
    let extrapolated = false;
    for (let i = 0; i < 8; i += 2) {
      const x = digits[i];
      const y = digits[i + 1];
      if (x === 9 || y === 6) extrapolated = true; // never observed in samples
      const yValue = 4 * y + 6;
      const byte0 = ((yValue & 0xf) << 4) | e98XHigh(x);
      const byte1 = (((4 * x + 3) & 0xf) << 4) | (5 + (yValue >> 4));
      out.push(byte0, byte1);
    }
    return { password: toHexUpper(out), extrapolated };
  }

  // ---- E84  (partial: build-stamp BCD) -------------------------------------

  function daysInYear(year) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 366 : 365;
  }

  // ordinal day-of-year (1-based) -> {day, month} using UTC to avoid DST drift
  function dateFromOrdinal(year, ordinal) {
    const d = new Date(Date.UTC(year, 0, 1));
    d.setUTCDate(d.getUTCDate() + (ordinal - 1));
    return { day: d.getUTCDate(), month: d.getUTCMonth() + 1 };
  }

  // Label grammar: PP YY DDD Q AAKX CCC S   (16 chars, positions 9-12 == "AAKX")
  function parseE84(serial) {
    const s = String(serial).trim().toUpperCase().replace(/\s+/g, "");
    if (s.length !== 16 || s.slice(8, 12) !== "AAKX") {
      throw new Error(
        "E84 serial must be 16 chars of the form PPYYDDDQAAKXCCCS " +
          "(characters 9–12 must be the literal AAKX)."
      );
    }
    const numeric = s.slice(0, 8) + s.slice(12);
    if (!/^[0-9]+$/.test(numeric)) {
      throw new Error("Every E84 field outside AAKX must be a decimal digit.");
    }
    const year2 = parseInt(s.slice(2, 4), 10);
    const ordinal = parseInt(s.slice(4, 7), 10);
    const year = 2000 + year2;
    const maximum = daysInYear(year);
    if (ordinal < 1 || ordinal > maximum) {
      throw new Error(`Day-of-year ${ordinal} is invalid for 20${pad2(year2)}.`);
    }
    const cal = dateFromOrdinal(year, ordinal);
    return {
      pp: parseInt(s.slice(0, 2), 10),
      v: parseInt(s[1], 10), // ones digit of PP
      year2,
      q: parseInt(s[7], 10),
      ccc: s.slice(12, 15), // 3-digit counter, copied verbatim
      s: parseInt(s[15], 10), // suffix ones-digit
      ddmmyy: pad2(cal.day) + pad2(cal.month) + pad2(year2),
    };
  }

  // The competing readings of the underdetermined 4th password digit K.
  // suffix_carry_c1 is the most parsimonious and fits every known row.
  function e84KCandidates(f) {
    const ccc = parseInt(f.ccc, 10);
    const c1 = Math.floor(ccc / 100) % 10; // hundreds digit of the counter
    return {
      // K copies the suffix digit S, plus a carry once the counter reaches 100+.
      // Fits every known row; recommended.
      suffix_carry_c1: mod10(f.s + 4 * c1),
      // K is a plain copy of S. Fits most rows; diverges on high counters.
      copy_of_S: f.s,
      // Structural readings that also fit but look overfit.
      plant_PPQ: mod10(4 * (f.v - 1) + f.q),
      suffix_CCCS: mod10(3 * ccc + 2 * f.s + 2),
    };
  }

  const K_RULE_LABELS = {
    suffix_carry_c1: "recommended · fits every known unit",
    copy_of_S: "copy of suffix digit",
    plant_PPQ: "plant/Q reading",
    suffix_CCCS: "counter/suffix reading",
  };

  // Extract the 6-digit build time (hhmmss) from the DataMatrix content.
  // Accepts a bare "hhmmss", or the raw barcode string whose build-record "T"
  // field ends in the time (e.g. "...T031471638182342" -> "182342").
  function extractHhmmss(datamatrix) {
    const raw = String(datamatrix).trim();
    if (/^[0-9]{6}$/.test(raw)) return raw;
    const tIdx = raw.toUpperCase().lastIndexOf("T");
    const digits = (tIdx >= 0 ? raw.slice(tIdx + 1) : raw).replace(/[^0-9]/g, "");
    if (digits.length < 6) {
      throw new Error(
        "Could not find a 6-digit build time in the DataMatrix. Paste the full " +
          "barcode text, or just the six hhmmss digits."
      );
    }
    return digits.slice(-6);
  }

  function validateTime(hhmmss) {
    const hh = +hhmmss.slice(0, 2);
    const mm = +hhmmss.slice(2, 4);
    const ss = +hhmmss.slice(4, 6);
    if (hh >= 24 || mm >= 60 || ss >= 60) {
      throw new Error(`${hhmmss} is not a valid time of day (hhmmss).`);
    }
    return { hh, mm, ss };
  }

  function calculateE84(serial, datamatrix) {
    const f = parseE84(serial);
    const hhmmss = extractHhmmss(datamatrix);
    validateTime(hhmmss);

    const kc = e84KCandidates(f);
    // Preserve rule priority order while de-duplicating on the K value.
    const seen = new Map();
    for (const [rule, k] of Object.entries(kc)) {
      if (!seen.has(k)) seen.set(k, []);
      seen.get(k).push(rule);
    }
    const candidates = [...seen.entries()].map(([k, rules]) => ({
      k,
      rules,
      recommended: rules.includes("suffix_carry_c1"),
      password: `${f.ccc}${k}${f.ddmmyy}${hhmmss}`,
    }));
    // Recommended candidate first.
    candidates.sort((a, b) => (b.recommended ? 1 : 0) - (a.recommended ? 1 : 0));

    return {
      counter: f.ccc, // CCC (solid)
      ddmmyy: f.ddmmyy, // DD MM YY (solid, from serial's YYDDD)
      hhmmss, // from the DataMatrix
      kCandidates: kc,
      candidates, // one full password per distinct K
      ruleLabels: K_RULE_LABELS,
    };
  }

  return {
    calculateE39,
    calculateE98,
    calculateE84,
    // exposed for tests / advanced use
    parseE84,
    e84KCandidates,
    extractHhmmss,
    lastEightDecimal,
  };
});
