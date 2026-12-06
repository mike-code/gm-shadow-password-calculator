/* app.js — UI wiring for the GM shadow password calculator. */
(function () {
  "use strict";

  const Calc = window.ShadowCalc;

  const statusText = {
    confirmed: "CONFIRMADA · reconstruída de código nativo",
    candidate: "CANDIDATA · quatro pares públicos; x=9 extrapolado",
    partial: "PARCIAL · quarto dígito K incerto",
    unsolved: "AINDA SEM FÓRMULA · não derivável por agora",
    none: "SEM SHADOW PASSWORD",
    aes: "TIPO AES · não derivável do serial",
  };
  const groups = [
    { label: "Regra resolvida", statuses: ["confirmed", "candidate", "partial"] },
    { label: "Sem regra ainda", statuses: ["unsolved"] },
    { label: "Sem shadow password", statuses: ["none"] },
    { label: "Segurança tipo AES", statuses: ["aes"] },
  ];
  const verification = new Map();
  let storageAvailable = true;

  // ---- element refs ----
  const $ = (id) => document.getElementById(id);
  const ecuSel = $("ecu");
  const confEl = $("ecu-conf");
  const inputsEl = $("inputs");
  const hintEl = $("hint");
  const imgEl = $("label-img");
  const capEl = $("label-cap");
  const outEl = $("output");
  const errEl = $("error");

  function currentFamily() {
    return Calc.families.find((family) => family.id === ecuSel.value);
  }

  function renderOptions() {
    for (const group of groups) {
      const optgroup = document.createElement("optgroup");
      optgroup.label = group.label;
      for (const family of Calc.families) {
        if (!group.statuses.includes(family.status)) continue;
        const option = document.createElement("option");
        option.value = family.id;
        option.textContent = family.name;
        optgroup.append(option);
      }
      ecuSel.append(optgroup);
    }
    $("family-count").textContent = `${Calc.families.length} entradas · regras, estado da família e checksum de flash`;
  }

  function renderFacts(fam) {
    const facts = $("family-facts");
    facts.replaceChildren();
    const mcu = document.createElement("b");
    mcu.textContent = `${fam.name} — MCU: ${fam.mcu}`;
    const memory = document.createElement("p");
    memory.textContent = fam.memory;
    facts.append(mcu, memory);
    fam.sources.forEach((source) => {
      const link = document.createElement("a");
      link.href = source.url;
      link.textContent = source.name;
      link.target = "_blank";
      link.rel = "noopener";
      facts.append(link, document.createTextNode(" · "));
    });
  }

  function vectorKey(family, vector) {
    return `gm-shadow-calculator:v1:verified:${family.id}:${vector.serial}:${vector.password}`;
  }

  function isVerified(key) {
    if (!verification.has(key)) {
      try {
        verification.set(key, localStorage.getItem(key) === "1");
      } catch (err) {
        storageAvailable = false;
        verification.set(key, false);
      }
    }
    return verification.get(key);
  }

  function renderVectors(fam) {
    const section = $("vectors");
    section.replaceChildren();
    section.hidden = fam.vectors.length === 0;
    if (section.hidden) return;
    const heading = document.createElement("h3");
    heading.textContent = "Pares conhecidos — teste e marque";
    const counter = document.createElement("p");
    counter.className = "vector-count";
    counter.setAttribute("aria-live", "polite");
    const note = document.createElement("p");
    note.className = "hint";
    function updateCount() {
      const count = fam.vectors.filter((v) => isVerified(vectorKey(fam, v))).length;
      counter.textContent = `${count} de ${fam.vectors.length} confirmados por você`;
      note.textContent = storageAvailable
        ? "Testar confere a conta com o par publicado; marcar registra o que você verificou. As marcações ficam neste navegador e neste endereço."
        : "Armazenamento local indisponível: marcações só nesta sessão. Permita localStorage para mantê-las após recarregar.";
    }
    section.append(heading, counter, note);
    for (const vector of fam.vectors) {
      const row = document.createElement("div");
      row.className = "vector-row";
      const label = document.createElement("label");
      label.className = "vector-mark";
      const check = document.createElement("input");
      check.type = "checkbox";
      const key = vectorKey(fam, vector);
      check.checked = isVerified(key);
      const text = document.createElement("span");
      text.textContent = `${vector.serial} → ${vector.password} · marcou ✓`;
      label.append(check, text);
      check.addEventListener("change", () => {
        verification.set(key, check.checked);
        try {
          if (check.checked) localStorage.setItem(key, "1");
          else localStorage.removeItem(key);
        } catch (err) {
          storageAvailable = false;
        }
        updateCount();
      });
      const test = document.createElement("button");
      test.className = "copy";
      test.type = "button";
      test.textContent = "TESTAR";
      const result = document.createElement("span");
      result.className = "vector-test";
      result.setAttribute("aria-live", "polite");
      test.addEventListener("click", () => {
        fam.inputs.forEach((input) => {
          $("in-" + input.id).value = vector[input.id] || "";
        });
        const calculated = run();
        result.textContent = calculated && (calculated.password === vector.password ||
          (calculated.candidates || []).some((candidate) => candidate.password === vector.password))
          ? "Conta confere com o par publicado" : "Não confere com o par publicado";
      });
      const source = document.createElement("a");
      source.href = vector.url;
      source.textContent = vector.source;
      source.target = "_blank";
      source.rel = "noopener";
      row.append(label, test, result, source);
      section.append(row);
    }
    updateCount();
  }

  function renderFamily() {
    const fam = currentFamily();
    confEl.textContent = statusText[fam.status];
    confEl.className = "confidence " + fam.status;
    hintEl.textContent = fam.hint;
    imgEl.closest("figure").hidden = !fam.label;
    if (fam.label) imgEl.src = fam.label;
    else imgEl.removeAttribute("src");
    imgEl.alt = `${fam.name} label`;
    capEl.textContent = fam.label ? `Etiqueta ${fam.name}` : "";
    $("password-actions").hidden = !fam.calculate;
    renderFacts(fam);

    inputsEl.innerHTML = "";
    fam.inputs.forEach((inp) => {
      const wrap = document.createElement("div");
      wrap.className = "field";
      const lab = document.createElement("label");
      lab.setAttribute("for", "in-" + inp.id);
      lab.textContent = inp.label;
      const field = document.createElement("input");
      field.type = "text";
      field.id = "in-" + inp.id;
      field.dataset.key = inp.id;
      field.placeholder = inp.placeholder;
      field.autocomplete = "off";
      field.spellcheck = false;
      field.addEventListener("keydown", (e) => {
        if (e.key === "Enter") run();
      });
      wrap.append(lab, field);
      inputsEl.append(wrap);
    });

    clearResults();
    renderVectors(fam);
    if (!fam.calculate) {
      showResult({ heading: `${fam.name} — ${statusText[fam.status]}`, rows: [], warn: fam.hint });
    }
  }

  function readInputs() {
    const values = {};
    inputsEl.querySelectorAll("input").forEach((el) => {
      values[el.dataset.key] = el.value.trim();
    });
    return values;
  }

  function clearResults() {
    outEl.hidden = true;
    errEl.hidden = true;
    outEl.innerHTML = "";
    errEl.textContent = "";
  }

  function showError(msg) {
    outEl.hidden = true;
    errEl.hidden = false;
    errEl.textContent = "✕ " + msg;
  }

  function pwRow(code, tag, tagCls) {
    const row = document.createElement("div");
    row.className = "pw";
    const codeEl = document.createElement("span");
    codeEl.className = "pw-code";
    codeEl.textContent = code;
    row.append(codeEl);
    if (tag) {
      const t = document.createElement("span");
      t.className = "pw-tag" + (tagCls ? " " + tagCls : "");
      t.textContent = tag;
      row.append(t);
    }
    const copy = document.createElement("button");
    copy.className = "copy";
    copy.type = "button";
    copy.textContent = "COPY";
    copy.addEventListener("click", () => {
      navigator.clipboard &&
        navigator.clipboard.writeText(code).then(() => {
          copy.textContent = "COPIED";
          setTimeout(() => (copy.textContent = "COPY"), 1200);
        });
    });
    row.append(copy);
    return row;
  }

  function showResult(build) {
    errEl.hidden = true;
    outEl.hidden = false;
    outEl.innerHTML = "";
    const h = document.createElement("h3");
    h.textContent = build.heading;
    outEl.append(h);
    build.rows.forEach((r) => outEl.append(r));
    if (build.breakdown) {
      const bd = document.createElement("div");
      bd.className = "breakdown";
      bd.innerHTML = build.breakdown;
      outEl.append(bd);
    }
    if (build.warn) {
      const w = document.createElement("div");
      w.className = "warn";
      w.innerHTML = "⚠ " + build.warn;
      outEl.append(w);
    }
  }

  function run() {
    clearResults();
    const fam = currentFamily();
    if (!fam.calculate) return;
    const v = readInputs();
    try {
      const r = fam.calculate(...fam.inputs.map((input) => v[input.id]));
      if (r.candidates) {
        showResult({
          heading: `${fam.name} password — ${r.candidates.length} candidato(s)`,
          rows: r.candidates.map((c) =>
            pwRow(c.password, c.recommended ? "recommended" : "K=" + c.k + " · alt", c.recommended ? "rec" : "")
          ),
          breakdown: `CCC: <b>${r.counter}</b> · DDMMYY: <b>${r.ddmmyy}</b> · hhmmss: <b>${r.hhmmss}</b>`,
          warn: r.candidates.length > 1
            ? "Os candidatos diferem apenas no dígito K incerto. Tente primeiro o recomendado."
            : null,
        });
      } else {
        showResult({
          heading: `${fam.name} shadow password`,
          rows: [pwRow(r.password, "16 hex", "rec")],
          warn: r.extrapolated
            ? "Este serial usa x=9, ainda não observado no corpus público. O ramo y=6 já foi corroborado por duas amostras reais."
            : null,
        });
      }
      return r;
    } catch (err) {
      showError(err.message || String(err));
    }
  }

  // ---- local checksum utility ---------------------------------------------
  function parseRanges(text) {
    if (!text.trim()) return undefined;
    return text.split(",").map((part) => {
      const match = part.trim().match(/^(0x[0-9a-f]+|[0-9]+)\s*-\s*(0x[0-9a-f]+|[0-9]+)$/i);
      if (!match) throw new Error("Use intervalos início-fim, separados por vírgula; decimal ou 0xHEX. O fim é exclusivo.");
      return [Number(match[1]), Number(match[2])];
    });
  }

  function checksumSourceChanged() {
    const isFile = $("checksum-source").value === "file";
    $("checksum-file-field").hidden = !isFile;
    $("checksum-hex-field").hidden = isFile;
    $("checksum-output").hidden = true;
    $("checksum-error").hidden = true;
  }

  async function runChecksum() {
    const button = $("checksum-btn");
    const output = $("checksum-output");
    const error = $("checksum-error");
    output.hidden = true;
    error.hidden = true;
    button.disabled = true;
    try {
      const options = {
        ranges: parseRanges($("checksum-ranges").value),
        exclude: parseRanges($("checksum-exclude").value),
        wordBits: Number($("checksum-word").value),
        bits: Number($("checksum-bits").value),
        endian: $("checksum-endian").value,
      };
      let bytes;
      let source;
      if ($("checksum-source").value === "file") {
        const file = $("checksum-file").files[0];
        if (!file) throw new Error("Selecione um arquivo BIN ou escolha a entrada hex.");
        source = file.name;
        bytes = new Uint8Array(await file.arrayBuffer());
      } else {
        const hex = $("checksum-hex").value.replace(/\s+/g, "");
        if (!hex || !/^(?:[0-9a-f]{2})+$/i.test(hex)) {
          throw new Error("Cole bytes hex completos (ex.: 12 34 56 78), sem prefixos 0x.");
        }
        bytes = new Uint8Array(hex.length / 2);
        for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        source = "bytes hex colados";
      }
      const r = Calc.additiveChecksum(bytes, options);
      output.replaceChildren();
      const heading = document.createElement("h3");
      heading.textContent = "Checksum aditivo — não validação completa da ECU";
      output.append(heading, pwRow(r.sumHex, "soma bruta"), pwRow(r.twosComplementHex, "complemento de dois", "rec"));
      const describe = (ranges) => ranges.length
        ? ranges.map(([start, end]) => `[0x${start.toString(16).toUpperCase()}, 0x${end.toString(16).toUpperCase()})`).join(", ")
        : "nenhuma";
      const details = document.createElement("pre");
      details.className = "breakdown checksum-details";
      details.textContent = [
        `Fonte: ${source} (${bytes.length} bytes)`,
        `Operandos: ${r.wordBits} bits; ordem: ${r.wordBits === 8 ? "não se aplica a bytes" : r.endian.toUpperCase()}; soma módulo 2^${r.bits}`,
        `Intervalos pedidos: ${describe(r.ranges)}`,
        `Intervalos somados: ${describe(r.includedRanges)}`,
        `Exclusões efetivas: ${describe(r.excludedRanges)}`,
        `Somados: ${r.includedBytes} bytes; excluídos: ${r.excludedBytes} bytes`,
        `Bytes do complemento (BE): ${r.storageBE}`,
        `Bytes do complemento (LE): ${r.storageLE}`,
        "Fim exclusivo; offsets no arquivo, não endereços do MCU. Nada foi alterado.",
      ].join("\n");
      output.append(details);
      output.hidden = false;
    } catch (err) {
      error.textContent = err.message || String(err);
      error.hidden = false;
    } finally {
      button.disabled = false;
    }
  }

  // ---- events ----
  ecuSel.addEventListener("change", renderFamily);
  $("calc-btn").addEventListener("click", run);
  $("clear-btn").addEventListener("click", () => {
    inputsEl.querySelectorAll("input").forEach((el) => (el.value = ""));
    clearResults();
    const first = inputsEl.querySelector("input");
    if (first) first.focus();
  });

  $("checksum-source").addEventListener("change", checksumSourceChanged);
  $("checksum-btn").addEventListener("click", runChecksum);
  $("checksum-example").addEventListener("click", () => {
    $("checksum-source").value = "file";
    $("checksum-ranges").value = "0x080000-0x082A00";
    $("checksum-exclude").value = "0x080000-0x080002";
    $("checksum-word").value = "16";
    $("checksum-bits").value = "16";
    $("checksum-endian").value = "be";
    checksumSourceChanged();
    $("checksum-example-note").hidden = false;
  });

  renderOptions();
  renderFamily();
})();
