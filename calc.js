/*
 * calc.js — GM Delco shadow / boot-password reconstructions.
 *
 * Faithful JavaScript port of the reference calculators. These are
 * REVERSE-ENGINEERED reconstructions and may contain mistakes:
 *
 *   - E39 / E39A : recovered from native code and confirmed. Treat as solid.
 *   - E98        : candidate construction, matches the four published vectors.
 *                  Pair-position y=6 is corroborated by two real samples;
 *                  x=9 remains extrapolated.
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

  // Low nibble of the first byte of each pair: byte0 = ((yv AND 0xF) << 4) | XHIGH(x).
  // Lookup over digits 0..9 is C C C C D D B B E E. Only x=9 stays unobserved.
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
      if (x === 9) extrapolated = true;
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

  // ---- additive flash checksums -------------------------------------------
  // Byte offsets are half-open. Exclusions remove whole operands, never
  // concatenate bytes across a hole. No ECU layout is inferred from a file.
  function additiveChecksum(bytes, options = {}) {
    if (!(bytes instanceof Uint8Array)) throw new TypeError("Use a Uint8Array of file bytes.");
    const { wordBits = 16, bits = 16, endian = "be" } = options;
    if (![8, 16, 32].includes(wordBits) || ![16, 32].includes(bits)) {
      throw new Error("Operand width must be 8, 16 or 32; accumulator width must be 16 or 32.");
    }
    if (endian !== "be" && endian !== "le") throw new Error("Endianness must be be or le.");
    const width = wordBits / 8;
    function normalize(ranges, name) {
      if (!Array.isArray(ranges)) throw new Error(`${name} must be an array of ranges.`);
      const result = ranges.map((range) => {
        if (!Array.isArray(range) || range.length !== 2) throw new Error(`${name}: use [start, endExclusive].`);
        const [start, end] = range;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
            start < 0 || start >= end || end > bytes.length) {
          throw new Error(`${name}: range must be nonempty and inside the file.`);
        }
        if (start % width || end % width) throw new Error(`${name}: offsets must align to ${width}-byte operands.`);
        return [start, end];
      }).sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < result.length; i++) {
        if (result[i][0] < result[i - 1][1]) throw new Error(`${name}: overlapping ranges would count bytes twice.`);
      }
      return result;
    }
    const ranges = normalize(options.ranges === undefined ? [[0, bytes.length]] : options.ranges, "Ranges");
    if (!ranges.length) throw new Error("Select at least one range.");
    const exclude = normalize(options.exclude === undefined ? [] : options.exclude, "Exclusions");
    const includedRanges = [];
    const excludedRanges = [];
    for (const [start, end] of ranges) {
      let cursor = start;
      for (const [exStart, exEnd] of exclude) {
        if (exEnd <= cursor) continue;
        if (exStart >= end) break;
        if (exStart > cursor) includedRanges.push([cursor, exStart]);
        const stop = Math.min(exEnd, end);
        excludedRanges.push([Math.max(cursor, exStart), stop]);
        cursor = stop;
      }
      if (cursor < end) includedRanges.push([cursor, end]);
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const little = endian === "le";
    let sum = 0;
    let includedBytes = 0;
    for (const [start, end] of includedRanges) {
      includedBytes += end - start;
      for (let offset = start; offset < end; offset += width) {
        const value = wordBits === 8 ? bytes[offset]
          : wordBits === 16 ? view.getUint16(offset, little) : view.getUint32(offset, little);
        sum = bits === 16 ? (sum + value) & 0xffff : (sum + value) >>> 0;
      }
    }
    const twosComplement = bits === 16 ? (-sum) & 0xffff : (-sum) >>> 0;
    const hex = (value) => value.toString(16).toUpperCase().padStart(bits / 4, "0");
    const twosComplementHex = hex(twosComplement);
    const storageBytes = twosComplementHex.match(/../g);
    return {
      sum, twosComplement, sumHex: hex(sum), twosComplementHex,
      storageBE: storageBytes.join(" "), storageLE: storageBytes.reverse().join(" "),
      ranges, excludedRanges, includedRanges, includedBytes,
      excludedBytes: excludedRanges.reduce((total, range) => total + range[1] - range[0], 0),
      wordBits, bits, endian,
    };
  }

  // ---- family registry -----------------------------------------------------
  // This is the only family list. The UI derives options, inputs and results
  // from it; a shared MCU is not evidence that a password formula is shared.
  const forumSource = {
    name: "pcmhacking — shadow passwords",
    url: "https://pcmhacking.net/forums/viewtopic.php?t=9370",
  };
  const serialInputs = [
    { id: "serial", label: "ECU serial", placeholder: "últimos 8 dígitos ou serial completo" },
  ];
  const mpc5566Memory = "Flash interna + shadow separada; confirmar tamanho e endereços no manual da variante.";
  const mpc5676Memory = "Flash interna + shadow separada; não aplicar o mapa do MPC5674F sem verificar a variante.";
  const mpc5674Memory = "Flash interna + shadow separada; confirmar o sufixo do MCU antes de usar endereços de outra família.";
  const e98Memory = "Flash principal: 0x00000000–0x003FFFFF (4 MiB). Shadow: 0x00FFC000–0x00FFFFFF (16 KiB). Senha de boot de 64 bits: 0x00FFFDD8–0x00FFFDDF; censorship word: 0x00FFFDE0. A shadow não faz parte do BIN de 4 MiB.";

  function statusFamily(id, name, mcu, memory, status = "unsolved", hint = "Shadow password reportada, mas ainda sem fórmula pública nesta calculadora. Não derivável por agora; não reutilize a regra de outra família.") {
    return { id, name, mcu, memory, status, hint, inputs: [], label: null, vectors: [], sources: [forumSource] };
  }

  const families = [
    {
      id: "e39", name: "E39 / E39A", mcu: "MPC5566", memory: mpc5566Memory,
      status: "confirmed", calculate: calculateE39, inputs: serialInputs,
      hint: "Informe o serial da etiqueta. Só os últimos 8 dígitos decimais são usados. E39 e E39A compartilham esta regra.",
      label: "assets/labels/e39.png", vectors: [], sources: [forumSource],
    },
    {
      id: "e98", name: "E98", mcu: "MPC5674F", memory: e98Memory,
      status: "candidate", calculate: calculateE98, inputs: serialInputs,
      hint: "Informe o serial da etiqueta. Só os últimos 8 dígitos decimais são usados. y=6 foi corroborado por duas amostras reais; somente x=9 permanece extrapolado. Quatro pares públicos conferem com a regra.",
      label: "assets/labels/e98.png",
      vectors: [
        { serial: "1122110826263323", password: "ECB6ECB62CF62CB6", source: "pcmhacking / unidade S10 E98", url: forumSource.url },
        { serial: "1117107872540185", password: "EBF56D76AC35AE36", source: "pcmhacking — kostia111 / Tre-Cool", url: "https://pcmhacking.net/forums/viewtopic.php?t=9377" },
        { serial: "8114015842057515", password: "ED35AC36ABF6AC76", source: "pcmhacking — morfi", url: forumSource.url },
        { serial: "1125017746780722", password: "ED366BF72C37ECB5", source: "pcmhacking — morfi", url: forumSource.url },
      ],
      sources: [
        forumSource,
        { name: "NXP MPC5674F reference manual", url: "https://www.nxp.com/docs/en/reference-manual/MPC5674FRM.pdf" },
        { name: "NXP AN3787", url: "https://www.nxp.com/docs/en/application-note/AN3787.pdf" },
      ],
    },
    {
      id: "e84", name: "E84", mcu: "MPC5676", memory: mpc5676Memory,
      status: "partial", calculate: calculateE84,
      inputs: [
        { id: "serial", label: "ECU serial", placeholder: "PPYYDDDQAAKXCCCS" },
        { id: "datamatrix", label: "DataMatrix / hhmmss", placeholder: "conteúdo do código 2D ou seis dígitos" },
      ],
      hint: "Informe o serial completo de 16 caracteres e o conteúdo do DataMatrix (ou hhmmss). A hora não vem do serial; o quarto dígito K ainda é incerto.",
      label: "assets/labels/e84.png", vectors: [], sources: [forumSource],
    },
    statusFamily("e35", "E35", "A confirmar por variante", "Shadow password reportada; MCU, capacidade e mapa não verificados neste catálogo."),
    statusFamily("e37", "E37", "A confirmar por variante", "M58BW016DB é uma referência de flash externa, não de MCU; identificação e mapa precisam ser verificados. Shadow password reportada."),
    statusFamily("e78", "E78", "MPC5566", mpc5566Memory),
    statusFamily("e78a", "E78A", "MPC5566", mpc5566Memory),
    statusFamily("e80", "E80", "MPC5676", mpc5676Memory),
    statusFamily("e81", "E81", "MPC5676", mpc5676Memory),
    statusFamily("e82", "E82", "MPC5676", mpc5676Memory),
    statusFamily("e83", "E83", "MPC5565", "Flash interna + shadow separada; capacidade e endereços dependem da variante."),
    statusFamily("e92", "E92", "MPC5674", mpc5674Memory),
    statusFamily("e92a", "E92A", "MPC5674", mpc5674Memory),
    statusFamily("e98a", "E98A", "MPC5674F", "Flash interna + shadow separada; mapa da variante E98A não verificado. A regra E98 não está validada para E98A."),
    statusFamily("e38", "E38", "A confirmar por variante", "Geração com flash externa AM29BDD160GB / S29CD016 (conferir peça). Sem shadow password reportada.", "none", "Sem shadow password: esta família não usa a senha de boot tratada aqui. Isso não significa ausência de outras proteções."),
    statusFamily("e67", "E67", "A confirmar por variante", "Geração com flash externa AM29BDD160GB / S29CD016 (conferir peça). Sem shadow password reportada.", "none", "Sem shadow password: esta família não usa a senha de boot tratada aqui. Isso não significa ausência de outras proteções."),
    statusFamily("e90", "E90", "A confirmar por variante", "Esquema de segurança tipo AES reportado; não há mapa de senha derivável do serial validado aqui.", "aes", "Segurança tipo AES: não derivável do serial por esta calculadora. Não aplicar as fórmulas shadow antigas."),
    statusFamily("e93", "E93", "A confirmar por variante", "Esquema de segurança tipo AES reportado; não há mapa de senha derivável do serial validado aqui.", "aes", "Segurança tipo AES: não derivável do serial por esta calculadora. Não aplicar as fórmulas shadow antigas."),
    statusFamily("e99", "E99", "A confirmar por variante", "Esquema de segurança tipo AES reportado; não há mapa de senha derivável do serial validado aqui.", "aes", "Segurança tipo AES: não derivável do serial por esta calculadora. Não aplicar as fórmulas shadow antigas."),
  ];

  return {
    calculateE39,
    calculateE98,
    calculateE84,
    families,
    additiveChecksum,
    // exposed for tests / advanced use
    parseE84,
    e84KCandidates,
    extractHhmmss,
    lastEightDecimal,
  };
});
