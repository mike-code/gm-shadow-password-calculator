/* app.js — UI wiring for the GM shadow password calculator. */
(function () {
  "use strict";

  const Calc = window.ShadowCalc;

  // Per-family UI configuration.
  const FAMILIES = {
    e39: {
      title: "E39 / E39A",
      confidence: {},
      label: "assets/labels/e39.png",
      labelCap: "",
      hint:
        "Enter the ECU <code>serial number</code> from the label. Only the last " +
        "8 digits are used. E39 and E39A share this algorithm.",
      inputs: [
        {
          id: "serial",
          label: "ECU serial",
          placeholder: "e.g. 1234567890123456",
        },
      ],
    },
    e98: {
      title: "E98",
      confidence: {},
      label: "assets/labels/e98.png",
      labelCap: "",
      hint:
        "Enter the ECU <code>serial number</code> from the label. Only the last " +
        "8 digits are used. A couple of digit values were never observed, so some " +
        "results are extrapolated.",
      inputs: [
        {
          id: "serial",
          label: "ECU serial",
          placeholder: "e.g. 8117004872003783",
        },
      ],
    },
    e84: {
      title: "E84",
      confidence: { text: "EXPERIMENTAL · shadow password's 4th character is uncertain", cls: "candidate" },
      label: "assets/labels/e84.png",
      labelCap: "",
      hint:
        "Enter the full 16-char <code>serial number</code> " +
        "and the <code>DataMatrix</code> content. The <code>DataMatrix</code> can be decoded using " +
        "<a target='_blank' href='https://www.dynamsoft.com/barcode-reader/barcode-types/datamatrix/'>Dynamsoft Barcode Reader</a>.",
      inputs: [
        {
          id: "serial",
          label: "ECU serial",
          placeholder: "PPYYDDDQAAKXCCCS",
        },
        {
          id: "datamatrix",
          label: "DataMatrix content",
          placeholder: "paste 2D barcode text",
        },
      ],
    },
  };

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
    return FAMILIES[ecuSel.value];
  }

  function renderFamily() {
    const fam = currentFamily();
    const conf = fam.confidence || {};
    if (conf.text) {
      confEl.textContent = conf.text;
      confEl.className = "confidence " + (conf.cls || "");
      confEl.style.display = "";
    } else {
      confEl.textContent = "";
      confEl.className = "confidence";
      confEl.style.display = "none";
    }
    hintEl.innerHTML = fam.hint;
    imgEl.src = fam.label;
    imgEl.alt = fam.labelCap || "ECU label";
    capEl.textContent = fam.labelCap;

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
    const fam = ecuSel.value;
    const v = readInputs();
    try {
      if (fam === "e39") {
        const r = Calc.calculateE39(v.serial);
        showResult({
          heading: "E39 / E39A shadow password",
          rows: [pwRow(r.password, "16 hex", "rec")],
          breakdown: "",
        });
      } else if (fam === "e98") {
        const r = Calc.calculateE98(v.serial);
        showResult({
          heading: "E98 shadow password",
          rows: [pwRow(r.password, "16 hex", "rec")],
          breakdown: "",
          warn: r.extrapolated
            ? "This serial uses a digit value that was never observed while the " +
              "algorithm was derived — treat the result as an extrapolation."
            : null,
        });
      } else if (fam === "e84") {
        const r = Calc.calculateE84(v.serial, v.datamatrix);
        const rows = r.candidates.map((c) =>
          pwRow(
            c.password,
            c.recommended ? "recommended" : "K=" + c.k + " · alt",
            c.recommended ? "rec" : ""
          )
        );
        const kInfo = r.candidates
          .map(
            (c) =>
              `<span class="k">K=${c.k}</span> (${c.rules
                .map((x) => r.ruleLabels[x] || x)
                .join(", ")})`
          )
          .join(" &nbsp;·&nbsp; ");
        showResult({
          heading:
            r.candidates.length > 1
              ? "E84 password — " + r.candidates.length + " candidates"
              : "E84 password",
          rows,
          breakdown: "",
          warn:
            r.candidates.length > 1
              ? "Two or more candidates differ only in the uncertain K digit. Try " +
                "the recommended one first."
              : null,
        });
      }
    } catch (err) {
      showError(err.message || String(err));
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

  renderFamily();
})();
