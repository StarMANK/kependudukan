/* Desa Masaran — Kependudukan: fetch bar + sync retry. Vanilla, no deps. */
(function () {
  "use strict";

  // narrow viewport: reload Data Penduduk with fewer cards per page so the
  // stacked-card list stays short (server can't see the viewport width)
  if (window.innerWidth <= 600 && location.pathname === "/data-penduduk" &&
      !/[?&]vw=/.test(location.search)) {
    var sep = location.search ? "&" : "?";
    location.replace(location.pathname + location.search + sep + "vw=" + window.innerWidth);
    return;
  }

  // ---------------------------------------------------------------- fetch bar
  // form pages use #q-resident; the hub page (Aksi Kependudukan) uses #q
  var input = document.getElementById("q-resident") || document.getElementById("q");
  var list = document.getElementById("resident-list");
  var toggle = document.getElementById("manual-toggle");
  if (!input || !list) return;

  // server picked a resident: ?nik= from the hub quick cards, or ?q=<NIK>
  // from the hub search pick — prefill the form with database data
  var qs = new URLSearchParams(location.search);
  var pickedNik = qs.get("nik") || (/^\d{15,16}$/.test(qs.get("q") || "") ? qs.get("q") : "");
  if (pickedNik) {
    fetch("/api/residents?q=" + encodeURIComponent(pickedNik))
      .then(function (res) { return res.json(); })
      .then(function (items) {
        var r = items.filter(function (x) { return x.nik === pickedNik; })[0];
        if (r) fill(document, r);
      })
      .catch(function () { /* leave form empty */ });
  }

  var timer = null;
  var active = -1;

  function close() {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    active = -1;
  }

  function fill(form, r) {
    var map = {
      nama: "nama", "no_kk": "no_kk", "alamat": "alamat_rt",
      "alamat_asal": "alamat_rt",
      "tempat_lahir": "tempat_lahir", "tanggal_lahir": "tanggal_lahir",
      "jenis_kelamin": "jenis_kelamin", "agama": "agama",
      "pekerjaan": "pekerjaan", "status_kawin": "status_kawin",
      "pendidikan_semula": "pendidikan", "agama_semula": "agama",
      "rt": "rt", "rw": "rw",
    };
    var f = document.getElementById("main-form");
    if (!f) return;
    Object.keys(map).forEach(function (name) {
      var el = f.querySelector('[name="' + name + '"]');
      if (el) el.value = r[map[name]] || "";
    });
    // master import keeps RT in alamat_rt; fall back so the form is not empty
    var rtEl = f.querySelector('[name="rt"]');
    if (rtEl && !rtEl.value && r.alamat_rt) rtEl.value = r.alamat_rt;
    var nik = f.querySelector('[name="nik"]');
    if (nik) nik.value = r.nik || "";
    close();
    input.value = r.nama + " (" + r.nik + ")";
  }

  // hub page (Aksi Kependudukan): picking a resident navigates to ?q=nik
  var hubForm = document.getElementById("hub-search");
  function hubPick(r) {
    close();
    input.value = r.nama + " (" + r.nik + ")";
    location.href = "/kependudukan?q=" + encodeURIComponent(r.nik);
  }

  function render(items) {
    list.innerHTML = "";
    if (!items.length) {
      var empty = document.createElement("li");
      empty.className = "rl-empty";
      empty.textContent = "Tidak ada hasil.";
      list.appendChild(empty);
    }
    items.forEach(function (r) {
      var li = document.createElement("li");
      var btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "option");
      var nameSpan = document.createElement("span");
      nameSpan.className = "rl-nama";
      nameSpan.textContent = r.nama || "(tanpa nama)";
      var nikSpan = document.createElement("span");
      nikSpan.className = "rl-nik";
      nikSpan.textContent = r.nik;
      btn.appendChild(nameSpan);
      btn.appendChild(nikSpan);
      btn.addEventListener("click", function () {
        if (hubForm) hubPick(r); else fill(document, r);
      });
      li.appendChild(btn);
      list.appendChild(li);
    });
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }

  var seq = 0;
  function search() {
    var q = input.value.trim();
    if (q.length < 2) { close(); return; }
    var my = ++seq;
    fetch("/api/residents?q=" + encodeURIComponent(q))
      .then(function (res) { return res.json(); })
      .then(function (items) { if (my === seq) render(items); })
      .catch(function () { if (my === seq) close(); });
  }

  input.addEventListener("input", function () {
    clearTimeout(timer);
    timer = setTimeout(search, 200);
  });

  input.addEventListener("keydown", function (e) {
    var items = list.querySelectorAll("li button");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (list.hidden || !items.length) return;
      e.preventDefault();
      active = e.key === "ArrowDown"
        ? (active + 1) % items.length
        : (active - 1 + items.length) % items.length;
      items.forEach(function (b, i) {
        b.parentElement.classList.toggle("active", i === active);
      });
      items[active].focus();
    } else if (e.key === "Enter" && active >= 0 && items[active]) {
      e.preventDefault();
      items[active].click();
    } else if (e.key === "Escape") {
      close();
    }
  });

  document.addEventListener("click", function (e) {
    if (!list.contains(e.target) && e.target !== input) close();
  });

  // manual / penduduk baru toggle: clear prefilled identity fields
  if (toggle) {
    toggle.addEventListener("click", function () {
      var on = toggle.getAttribute("aria-pressed") === "true";
      toggle.setAttribute("aria-pressed", String(!on));
      var f = document.getElementById("main-form");
      if (!f) return;
      if (!on) {
        ["nama", "no_kk", "alamat", "alamat_asal", "tempat_lahir",
         "tanggal_lahir", "agama", "rt", "rw"].forEach(function (n) {
          var el = f.querySelector('[name="' + n + '"]');
          if (el) el.value = "";
        });
        var nikEl = f.querySelector('[name="nik"]');
        if (nikEl) nikEl.value = "";
        input.value = "";
        close();
      }
    });
  }
})();