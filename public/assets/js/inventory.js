/* Inventory IT: autocomplete, modal tambah/ubah, modal pinjamkan laptop/Chromebook, dan aksi massal guru/siswa. */
(function () {
  'use strict';

  var csrf = (document.querySelector('meta[name="csrf-token"]') || {}).content || '';
  var SPEC = ['brand', 'model', 'processor', 'ram_gb', 'storage_gb', 'year', 'model_id'];
  var SWAL_COLORS = { confirmButtonColor: '#034EA2', cancelButtonColor: '#616161' };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function norm(s) { return String(s == null ? '' : s).trim().toLowerCase(); }
  function show(el, on) { if (el) { el.classList.toggle('d-none', !on); } }
  function num(n) { return Number(n).toLocaleString('id-ID'); }
  function extend(a, b) { Object.keys(b).forEach(function (k) { a[k] = b[k]; }); return a; }
  /* Kolom form berdasarkan nama akhir, untuk name="brand" maupun name="item[brand]". */
  function field(scope, key) {
    return scope.querySelector('[name="' + key + '"], [name$="[' + key + ']"]');
  }
  /* Teks kategori dari form pinjamkan: data-what (Laptop/Chromebook), data-who (guru/siswa). */
  function words(el) {
    var f = (el && el.closest('[data-what]')) || document.getElementById('assign-form') || { dataset: {} };
    return { what: f.dataset.what || 'barang', who: f.dataset.who || 'pengguna', out: f.dataset.outLabel || 'Keluar' };
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  // ------------------------------------------------------------ autocomplete

  var RENDER = {
    holder: function (p) {
      return {
        main: p.name,
        sub: [p.grade ? 'Kelas ' + p.grade : '', p.level, p.code, p.cohort ? 'Angkatan ' + p.cohort : '', p.out ? p.status_label : '', p.item_label ? 'memegang ' + p.item_label : ''].filter(Boolean).join(' · ')
      };
    },
    item: function (i) {
      return {
        main: i.label + (i.serial ? ' · SN ' + i.serial : ''),
        sub: [(i.brand + ' ' + i.model).trim(), i.holder ? 'dipegang ' + i.holder : i.status_label].filter(Boolean).join(' · ')
      };
    },
    model: function (m) {
      return { main: (m.brand + ' ' + m.model).trim(), sub: m.spec };
    }
  };
  function emptyText(type, input) {
    var w = words(input);
    if (type === 'holder') { return 'Belum ada di Data ' + cap(w.who) + ': akan ditambahkan sebagai ' + w.who + ' baru.'; }
    if (type === 'item') { return 'Belum ada di Data ' + w.what + ': akan ditambahkan sebagai ' + w.what + ' baru.'; }
    return 'Tidak ada master yang cocok.';
  }
  var acCount = 0;

  function exactMatch(type, items, q) {
    q = norm(q);
    if (!q) { return null; }
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (type === 'holder' && (norm(it.name) === q || (it.code && norm(it.code) === q))) { return it; }
      if (type === 'item' && (norm(it.label) === q || (it.serial && norm(it.serial) === q))) { return it; }
    }
    return null;
  }

  function autocomplete(input) {
    var type = input.dataset.ac;
    var wrap = input.closest('.inv-ac') || input.parentNode;
    var menu = document.createElement('div');
    menu.className = 'inv-ac-menu';
    menu.id = 'inv-ac-' + (++acCount);
    menu.setAttribute('role', 'listbox');
    menu.hidden = true;
    wrap.appendChild(menu);
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', menu.id);

    var timer = null, seq = 0, items = [], active = -1;

    function close() {
      menu.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      active = -1;
    }
    function highlight(index) {
      var opts = menu.querySelectorAll('.inv-ac-item');
      active = index;
      for (var i = 0; i < opts.length; i++) {
        opts[i].classList.toggle('active', i === index);
        opts[i].setAttribute('aria-selected', i === index ? 'true' : 'false');
      }
      if (opts[index]) { opts[index].scrollIntoView({ block: 'nearest' }); }
    }
    function render(q) {
      menu.textContent = '';
      items.forEach(function (it, index) {
        var r = RENDER[type](it);
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'inv-ac-item';
        btn.setAttribute('role', 'option');
        btn.id = menu.id + '-' + index;
        btn.innerHTML = '<span class="inv-ac-main">' + esc(r.main) + '</span>' + (r.sub ? '<span class="inv-ac-sub">' + esc(r.sub) + '</span>' : '');
        btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
        btn.addEventListener('click', function () { pick(it); });
        menu.appendChild(btn);
      });
      if (!items.length && q) {
        var none = document.createElement('div');
        none.className = 'inv-ac-empty';
        none.textContent = emptyText(type, input);
        menu.appendChild(none);
      }
      menu.hidden = !items.length && !q;
      input.setAttribute('aria-expanded', menu.hidden ? 'false' : 'true');
      active = -1;
    }
    function search() {
      var q = input.value.trim();
      var mine = ++seq;
      if (!q && type !== 'model') {
        items = [];
        close();
        input.dispatchEvent(new CustomEvent('ac:results', { detail: { q: q, items: items } }));
        return;
      }
      fetch('/api/search?type=' + encodeURIComponent(type) + '&cat=' + encodeURIComponent(input.dataset.acCat || '') + '&q=' + encodeURIComponent(q), {
        headers: { 'Accept': 'application/json' }, credentials: 'same-origin'
      }).then(function (res) {
        if (res.status === 401) { throw new Error('Sesi berakhir. Muat ulang halaman lalu masuk lagi.'); }
        return res.json();
      }).then(function (json) {
        if (mine !== seq) { return; }
        items = json.results || [];
        if (document.activeElement === input) { render(q); }
        input.dispatchEvent(new CustomEvent('ac:results', { detail: { q: q, items: items } }));
      }).catch(function (err) {
        if (mine === seq) { Ipeka.toast(err.message || 'Pencarian gagal.', 'danger'); }
      });
    }
    function pick(it) {
      var r = RENDER[type](it);
      input.value = type === 'item' ? it.label : (type === 'holder' ? it.name : r.main);
      input.dataset.picked = '1';
      close();
      input.dispatchEvent(new CustomEvent('ac:pick', { detail: it }));
    }

    input.addEventListener('input', function () {
      if (input.dataset.picked) {
        delete input.dataset.picked;
        input.dispatchEvent(new CustomEvent('ac:clear'));
      }
      clearTimeout(timer);
      timer = setTimeout(search, 200);
    });
    input.addEventListener('focus', function () {
      if (!input.dataset.picked && (input.value.trim() || type === 'model')) { search(); }
    });
    input.addEventListener('blur', function () { setTimeout(close, 120); });
    input.addEventListener('keydown', function (e) {
      if (menu.hidden) { return; }
      var count = menu.querySelectorAll('.inv-ac-item').length;
      if (e.key === 'ArrowDown' && count) {
        e.preventDefault();
        highlight((active + 1) % count);
      } else if (e.key === 'ArrowUp' && count) {
        e.preventDefault();
        highlight((active - 1 + count) % count);
      } else if (e.key === 'Enter' && active >= 0) {
        e.preventDefault();
        pick(items[active]);
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    });
    input.acPick = pick;
    input.acReset = function () {
      delete input.dataset.picked;
      items = [];
      seq++;
      close();
    };
    input.acItems = function () { return items; };
  }

  document.querySelectorAll('input[data-ac]').forEach(autocomplete);

  /* Master terpilih mengisi spesifikasi di kontainer data-ac-target. */
  document.querySelectorAll('input[data-ac="model"]').forEach(function (input) {
    input.addEventListener('ac:pick', function (e) {
      var box = document.querySelector(input.dataset.acTarget);
      var m = e.detail;
      SPEC.forEach(function (k) {
        var f = field(box, k);
        if (f) { f.value = k === 'model_id' ? m.id : (m[k] == null ? '' : m[k]); }
      });
      var next = input.closest('form').querySelector('[name="label"], [name="item[label]"]');
      if (next && !next.value) { next.focus(); }
    });
  });

  // ------------------------------------------------------------ modal tambah/ubah biasa

  function fillForm(modalEl, data, error) {
    var form = modalEl.querySelector('form');
    var title = modalEl.querySelector('[data-title-add]');
    form.reset();
    form.querySelectorAll('input[data-ac]').forEach(function (i) { if (i.acReset) { i.acReset(); } });
    form.elements.id.value = data.id || '';
    if (title) { title.textContent = data.id ? title.dataset.titleEdit : title.dataset.titleAdd; }
    Object.keys(data).forEach(function (key) {
      var f = form.elements[key];
      // RadioNodeList (pilihan radio, mis. peran): .value memilih radio yang nilainya sama.
      if (!f || key === 'id' || (!f.name && !(window.RadioNodeList && f instanceof RadioNodeList))) { return; }
      f.value = data[key] == null ? '' : data[key];
    });
    var err = modalEl.querySelector('[data-form-error]');
    if (err) { err.textContent = error || ''; show(err, !!error); }
    form.querySelectorAll('[data-add-only]').forEach(function (b) { show(b, !data.id); });

    // Data barang: status Dipinjam hanya lewat serah terima.
    var status = form.elements.status;
    var holderNote = form.querySelector('[data-holder-note]');
    if (status && holderNote) {
      var assigned = data.status === 'assigned', repair = data.status === 'repair';
      status.disabled = assigned || repair;
      holderNote.textContent = repair ? 'Sedang diperbaiki. Status berubah saat perbaikan diselesaikan di menu Perbaikan.'
        : (assigned ? 'Dipegang ' + (data.holder_name || 'peminjam') + '. Status berubah lewat Serah Terima (Kembalikan).' : '');
      show(holderNote, assigned || repair);
    }
    // Data guru/siswa: diset Resign/Keluar padahal masih memegang barang.
    var resign = form.querySelector('[data-resign-warning]');
    if (resign) {
      form.dataset.holding = data.item_label || '';
      resign.querySelector('[data-resign-label]').textContent = data.item_label || '';
      updateResign(form);
    }
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }

  function updateResign(form) {
    var resign = form.querySelector('[data-resign-warning]');
    var on = !!form.dataset.holding && form.elements.status.value === resign.dataset.outStatus;
    show(resign, on);
    resign.querySelector('input').disabled = !on;
  }

  document.querySelectorAll('[data-edit]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      fillForm(document.querySelector(btn.dataset.editTarget), JSON.parse(btn.dataset.edit || '{}'));
    });
  });
  document.querySelectorAll('[data-resign-warning]').forEach(function (box) {
    var form = box.closest('form');
    form.elements.status.addEventListener('change', function () { updateResign(form); });
  });
  var reopen = document.querySelector('[data-reopen]');
  if (reopen) {
    fillForm(document.querySelector(reopen.dataset.reopen), JSON.parse(reopen.dataset.reopenData || '{}'), reopen.dataset.reopenError);
    if (!reopen.dataset.reopenError) {
      var label = document.querySelector(reopen.dataset.reopen + ' [name="label"]');
      if (label) { setTimeout(function () { label.focus(); }, 400); }
    }
  }

  // ------------------------------------------------------------ aksi massal guru/siswa

  var bulkForm = document.querySelector('[data-bulk-form]');
  if (bulkForm) {
    var bar = document.querySelector('[data-bulk-bar]');
    var all = document.querySelector('[data-bulk-all]');
    var boxes = Array.prototype.slice.call(document.querySelectorAll('[data-bulk-id]'));
    var filterBtn = bar.querySelector('[data-bulk-filter]');
    var countEl = bar.querySelector('[data-bulk-count]');
    var bd = bulkForm.dataset;
    var filterTotal = parseInt(bd.filterTotal, 10) || 0;
    var filterMode = false;

    var picked = function () { return boxes.filter(function (b) { return b.checked; }); };
    var update = function () {
      var sel = picked();
      if (sel.length < boxes.length) { filterMode = false; }
      all.checked = boxes.length > 0 && sel.length === boxes.length;
      all.indeterminate = sel.length > 0 && sel.length < boxes.length;
      show(bar, sel.length > 0);
      countEl.textContent = filterMode
        ? 'Semua ' + num(filterTotal) + ' ' + bd.who + ' hasil filter dipilih.'
        : num(sel.length) + ' ' + bd.who + ' dipilih.';
      show(filterBtn, !filterMode && sel.length === boxes.length && filterTotal > boxes.length);
    };
    boxes.forEach(function (b) { b.addEventListener('change', update); });
    all.addEventListener('change', function () {
      boxes.forEach(function (b) { b.checked = all.checked; });
      update();
    });
    filterBtn.addEventListener('click', function () { filterMode = true; update(); });
    bar.querySelector('[data-bulk-clear]').addEventListener('click', function () {
      boxes.forEach(function (b) { b.checked = false; });
      filterMode = false;
      update();
    });

    // Siswa: Naik kelas, Ubah kelas, Kembalikan Chromebook.
    var studentOp = function (op, sel, n, holding, opts) {
      var who = num(n) + ' ' + bd.who;
      var last = parseInt(bd.lastGrade, 10);
      if (op === 'promote') {
        var grad, gradHolding, noPromote;
        if (filterMode) {
          grad = parseInt(bd.filterGraduate, 10) || 0;
          gradHolding = parseInt(bd.filterGraduateHolding, 10) || 0;
          noPromote = parseInt(bd.filterNoPromote, 10) || 0;
        } else {
          grad = sel.filter(function (b) { return parseInt(b.dataset.grade, 10) === last; }).length;
          gradHolding = sel.filter(function (b) { return parseInt(b.dataset.grade, 10) === last && b.dataset.holding; }).length;
          noPromote = sel.filter(function (b) { return !b.dataset.grade; }).length;
        }
        var lines = ['<p>Kelas naik satu tingkat; kelas ' + last + ' menjadi <strong>lulus</strong> (status ' + esc(bd.outLabel) + ').</p>',
          '<p class="small text-secondary">Kelas tujuan harus kosong: luluskan kelas ' + last + ' dulu, lalu naikkan kelas ' + (last - 1) + ', dan seterusnya. Memilih beberapa kelas sekaligus juga bisa (diproses dari kelas tertinggi). Siswa tinggal kelas: naikkan semua dulu, lalu kembalikan dengan Ubah kelas.</p>'];
        if (grad) { lines.push('<p class="mb-1">' + num(grad) + ' siswa kelas ' + last + ' akan lulus.</p>'); }
        if (noPromote) { lines.push('<p class="mb-1 text-secondary">' + num(noPromote) + ' dilewati (tanpa kelas atau berstatus ' + esc(bd.outLabel) + ').</p>'); }
        extend(opts, { icon: 'question', title: 'Naikkan kelas ' + who + '?', html: lines.join(''), confirmButtonText: 'Ya, naik kelas' });
        if (gradHolding) {
          extend(opts, { input: 'checkbox', inputValue: 1,
            inputPlaceholder: num(gradHolding) + ' ' + bd.itemLabel + ' milik siswa yang lulus dicatat sudah dikembalikan hari ini (status Tersedia).' });
        }
        Swal.fire(opts).then(function (r) {
          if (r.isConfirmed) { submitBulk('promote', gradHolding && r.value === 1); }
        });
        return;
      }
      if (op === 'set_grade') {
        var options = { '': 'Kosongkan kelas' };
        bd.grades.split(',').forEach(function (g) { options[g] = 'Kelas ' + g; });
        extend(opts, { icon: 'question', title: 'Ubah kelas ' + who, input: 'select', inputOptions: options, inputValue: bd.grades.split(',')[0],
          text: 'Untuk koreksi, mengisi kelas awal, atau siswa tinggal kelas.', confirmButtonText: 'Simpan' });
        Swal.fire(opts).then(function (r) {
          if (r.isConfirmed) { submitBulk('set_grade', false, { grade: r.value || '' }); }
        });
        return;
      }
      if (!holding) {
        Swal.fire(extend({ icon: 'info', title: 'Tidak ada ' + bd.itemLabel + ' yang dipegang', text: 'Siswa terpilih tidak sedang memegang ' + bd.itemLabel + '.' }, SWAL_COLORS));
        return;
      }
      var statusOpts = JSON.parse(bd.returnStatus).map(function (o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join('');
      extend(opts, {
        icon: 'question',
        title: 'Kembalikan ' + num(holding) + ' ' + bd.itemLabel + '?',
        html: '<div class="text-start">'
          + (n > holding ? '<p class="small text-secondary">' + num(n - holding) + ' siswa lain tidak memegang ' + esc(bd.itemLabel) + ' dan dilewati.</p>' : '')
          + '<label class="form-label" for="br-date">Tanggal kembali</label><input class="form-control mb-2" id="br-date" type="date" value="' + esc(bd.today) + '" max="' + esc(bd.today) + '">'
          + '<label class="form-label" for="br-status">Status ' + esc(bd.itemLabel) + ' setelah kembali</label><select class="form-select mb-2" id="br-status">' + statusOpts + '</select>'
          + '<label class="form-label" for="br-cond">Kondisi / catatan</label><input class="form-control" id="br-cond" maxlength="200" placeholder="mis. lengkap dengan charger"></div>',
        confirmButtonText: 'Ya, kembalikan',
        preConfirm: function () {
          var d = document.getElementById('br-date').value;
          if (!d) { Swal.showValidationMessage('Isi tanggal kembali.'); return false; }
          return { returned_at: d, status_after: document.getElementById('br-status').value, condition_in: document.getElementById('br-cond').value };
        }
      });
      Swal.fire(opts).then(function (r) {
        if (r.isConfirmed) { submitBulk('return', false, r.value); }
      });
    };

    var submitBulk = function (op, returnDevices, extra) {
      bulkForm.querySelectorAll('input[name="ids[]"]').forEach(function (i) { i.remove(); });
      Object.keys(extra || {}).forEach(function (k) { if (bulkForm.elements[k]) { bulkForm.elements[k].value = extra[k]; } });
      bulkForm.elements.op.value = op;
      bulkForm.elements.scope.value = filterMode ? 'filter' : 'ids';
      bulkForm.elements.return_devices.value = returnDevices ? '1' : '';
      if (!filterMode) {
        picked().forEach(function (b) {
          var i = document.createElement('input');
          i.type = 'hidden';
          i.name = 'ids[]';
          i.value = b.value;
          bulkForm.appendChild(i);
        });
      }
      bulkForm.submit();
    };

    bar.querySelectorAll('[data-bulk-op]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var op = btn.dataset.bulkOp;
        var sel = picked();
        var n = filterMode ? filterTotal : sel.length;
        var holding = filterMode ? (parseInt(bd.filterHolding, 10) || 0) : sel.filter(function (b) { return b.dataset.holding; }).length;
        var who = num(n) + ' ' + bd.who;
        var opts = extend({ icon: 'warning', showCancelButton: true, cancelButtonText: 'Batal', reverseButtons: true }, SWAL_COLORS);
        if (op === 'promote' || op === 'set_grade' || op === 'return') {
          studentOp(op, sel, n, holding, opts);
          return;
        }
        if (op === 'out') {
          extend(opts, {
            title: 'Set ' + who + ' menjadi ' + bd.outLabel + '?',
            text: holding ? '' : 'Tidak ada ' + bd.itemLabel + ' yang sedang dipegang.',
            confirmButtonText: 'Ya, set ' + bd.outLabel
          });
          if (holding) {
            extend(opts, {
              input: 'checkbox',
              inputValue: 1,
              inputPlaceholder: num(holding) + ' ' + bd.itemLabel + ' masih dipegang. Catat sudah dikembalikan hari ini (status Tersedia).'
            });
          }
        } else if (op === 'active') {
          extend(opts, { icon: 'question', title: 'Set ' + who + ' menjadi Aktif?', confirmButtonText: 'Ya, set Aktif' });
        } else {
          extend(opts, {
            title: 'Hapus ' + who + '?',
            text: 'Hanya ' + bd.who + ' berstatus ' + bd.outLabel + ' yang tidak memegang ' + bd.itemLabel + ' yang dihapus; sisanya dilewati. Riwayat peminjaman tetap tersimpan dengan namanya.',
            confirmButtonText: 'Ya, hapus',
            confirmButtonColor: '#B42318'
          });
        }
        Swal.fire(opts).then(function (r) {
          if (r.isConfirmed) { submitBulk(op, op === 'out' && holding && r.value === 1); }
        });
      });
    });
    update();
  }

  // ------------------------------------------------------------ ajukan perbaikan (FPP)

  var repairModal = document.getElementById('repair-modal');
  if (repairModal) {
    var rForm = document.getElementById('repair-form');
    var rErr = rForm.querySelector('[data-repair-error]');
    var rBtn = rForm.querySelector('button[type="submit"]');
    var rFail = function (msg) { rErr.textContent = msg; show(rErr, true); };
    document.querySelectorAll('[data-repair]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var d = JSON.parse(btn.dataset.repair);
        var date = rForm.elements.request_date.value;
        rForm.reset();
        rForm.elements.request_date.value = date;
        rForm.elements.item_id.value = d.id;
        rForm.querySelector('[data-repair-item]').innerHTML = '<strong>' + esc(d.label) + '</strong><div class="small text-secondary">' + esc(d.desc) + '</div>';
        show(rErr, false);
        rBtn.disabled = false;
        bootstrap.Modal.getOrCreateInstance(repairModal).show();
      });
    });
    repairModal.addEventListener('shown.bs.modal', function () { rForm.elements.fpp_no.focus(); });
    rForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var el = rForm.elements;
      var missing = ['fpp_no', 'request_date', 'description'].filter(function (k) { return !el[k].value.trim(); });
      if (missing.length) { rFail('Isi No FPP, Tanggal, dan Keterangan.'); el[missing[0]].focus(); return; }
      // Tab cetak dibuka langsung saat klik supaya tidak diblokir browser, lalu diarahkan setelah tersimpan.
      var win = window.open('', '_blank');
      rBtn.disabled = true;
      show(rErr, false);
      fetch('/api/repair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-CSRF-Token': csrf },
        credentials: 'same-origin',
        body: JSON.stringify({ item_id: el.item_id.value, fpp_no: el.fpp_no.value, request_date: el.request_date.value, description: el.description.value })
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (json) { return { res: res, json: json }; });
      }).then(function (r) {
        rBtn.disabled = false;
        if (r.res.ok) {
          if (win) { win.location.href = r.json.url; } else { window.location.href = r.json.url; return; }
          bootstrap.Modal.getOrCreateInstance(repairModal).hide();
          Ipeka.toast(r.json.message, 'success');
          return;
        }
        if (win) { win.close(); }
        rFail(r.res.status === 419 || r.res.status === 401 ? 'Sesi berakhir. Muat ulang halaman lalu masuk lagi.' : (r.json.error || 'Gagal menyimpan. Coba lagi.'));
      }).catch(function () {
        rBtn.disabled = false;
        if (win) { win.close(); }
        rFail('Tidak bisa terhubung ke server. Coba lagi.');
      });
    });
  }

  // ------------------------------------------------------------ selesaikan perbaikan

  var finishModal = document.getElementById('finish-modal');
  if (finishModal) {
    var fForm = document.getElementById('finish-form');
    var fErr = fForm.querySelector('[data-finish-error]');
    var fBox = fForm.querySelector('[data-replace-fields]');
    var fState = null;
    var fOutcome = function () { return (fForm.querySelector('[name="outcome"]:checked') || {}).value; };
    var fNote = fForm.querySelector('[data-replace-note]');
    var fToggle = function () {
      var other = !!(fState && fState.other); // Lain-Lain: hanya catatan pengganti, tanpa barang baru
      var on = fOutcome() === 'replaced' && !other;
      show(fBox, on);
      show(fNote, fOutcome() === 'replaced' && other);
      fNote.querySelector('input').disabled = !(fOutcome() === 'replaced' && other);
      fBox.querySelectorAll('input').forEach(function (i) {
        var wrap = i.closest('[data-field]');
        i.disabled = !on || (wrap && fState && fState.fields.indexOf(wrap.dataset.field) === -1);
      });
    };
    var fOpen = function (d, values, error) {
      fState = d;
      fForm.reset();
      fForm.elements.id.value = d.id;
      fForm.querySelector('[data-finish-item]').innerHTML = '<strong>' + esc(d.label) + '</strong> <span class="text-secondary">FPP ' + esc(d.fpp) + '</span>'
        + '<div class="small text-secondary">' + esc(d.desc) + '</div>' + (d.holder ? '<div class="small">Dipegang ' + esc(d.holder) + '</div>' : '');
      fForm.querySelector('[data-finish-what]').textContent = d.what;
      fForm.elements.finish_note.value = d.finish_note || '';
      fForm.querySelector('[data-type-label]').textContent = d.type_label;
      fForm.querySelectorAll('[data-field]').forEach(function (w) { show(w, d.fields.indexOf(w.dataset.field) !== -1); });
      var item = values || d.item || {};
      Object.keys(item).forEach(function (k) { var f = fForm.elements['item[' + k + ']']; if (f) { f.value = item[k] == null ? '' : item[k]; } });
      var replace = fForm.querySelector('[data-replace-choice]');
      show(replace, d.can_replace);
      if (d.outcome && fForm.querySelector('[name="outcome"][value="' + d.outcome + '"]')) {
        fForm.querySelector('[name="outcome"][value="' + d.outcome + '"]').checked = true;
      }
      fErr.textContent = error || '';
      show(fErr, !!error);
      fToggle();
      bootstrap.Modal.getOrCreateInstance(finishModal).show();
    };
    fForm.querySelectorAll('[name="outcome"]').forEach(function (r) { r.addEventListener('change', fToggle); });
    document.querySelectorAll('[data-finish]').forEach(function (btn) {
      btn.addEventListener('click', function () { fOpen(JSON.parse(btn.dataset.finish)); });
    });
    fForm.addEventListener('submit', function (e) {
      if (fOutcome() === 'replaced' && !fState.other) {
        var missing = ['label', 'brand'].concat(fState.fields.indexOf('model') !== -1 ? ['model'] : []).filter(function (k) { return !fForm.elements['item[' + k + ']'].value.trim(); });
        if (missing.length) {
          e.preventDefault();
          fErr.textContent = 'Barang baru: isi Label, Brand' + (fState.fields.indexOf('model') !== -1 ? ', dan ' + fState.type_label : '') + '.';
          show(fErr, true);
          fForm.elements['item[' + missing[0] + ']'].focus();
        }
      }
    });
    var fReopen = document.querySelector('[data-finish-reopen]');
    if (fReopen) {
      var rd = JSON.parse(fReopen.dataset.finishReopen);
      var btn = document.querySelector('[data-finish]') && Array.prototype.slice.call(document.querySelectorAll('[data-finish]')).filter(function (b) { return JSON.parse(b.dataset.finish).id === rd.id; })[0];
      if (btn) {
        var base = JSON.parse(btn.dataset.finish);
        base.outcome = rd.outcome;
        base.finish_note = rd.finish_note;
        fOpen(base, rd.outcome === 'replaced' ? rd.item : null, rd.error);
      }
    }
  }

  // ------------------------------------------------------------ perbaikan Lain-Lain (barang di luar data)

  var otherModal = document.getElementById('other-modal');
  if (otherModal) {
    var oForm = document.getElementById('other-form');
    var oErr = oForm.querySelector('[data-other-error]');
    var oBtn = oForm.querySelector('[data-other-submit]');
    var oFail = function (msg) { oErr.textContent = msg; show(oErr, true); };
    var oOpen = function (d) {
      var date = oForm.elements.request_date.defaultValue;
      oForm.reset();
      oForm.elements.id.value = d ? d.id : '';
      oForm.elements.request_date.value = date;
      if (d) {
        ['name', 'spec', 'serial', 'room', 'level', 'qty', 'fpp_no', 'request_date', 'description'].forEach(function (k) {
          oForm.elements[k].value = d[k] == null ? '' : d[k];
        });
      }
      document.getElementById('other-title').textContent = d ? 'Ubah Perbaikan Lain-Lain' : 'Tambah Perbaikan Lain-Lain';
      oBtn.innerHTML = d ? '<i class="ri-check-line me-1"></i>Simpan' : '<i class="ri-printer-line me-1"></i>Simpan &amp; cetak FPP';
      show(oErr, false);
      oBtn.disabled = false;
      bootstrap.Modal.getOrCreateInstance(otherModal).show();
    };
    document.querySelectorAll('[data-other-add]').forEach(function (b) { b.addEventListener('click', function () { oOpen(null); }); });
    document.querySelectorAll('[data-other-edit]').forEach(function (b) { b.addEventListener('click', function () { oOpen(JSON.parse(b.dataset.otherEdit)); }); });
    otherModal.addEventListener('shown.bs.modal', function () { oForm.elements.name.focus(); });
    oForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var el = oForm.elements;
      var missing = ['name', 'qty', 'fpp_no', 'request_date', 'description'].filter(function (k) { return !el[k].value.trim(); });
      if (missing.length) { oFail('Isi Nama barang, Jumlah, No FPP, Tanggal, dan Keterangan.'); el[missing[0]].focus(); return; }
      var edit = !!el.id.value;
      // Tambah: tab cetak dibuka saat klik supaya tidak diblokir browser, lalu diarahkan setelah tersimpan.
      var win = edit ? null : window.open('', '_blank');
      var body = { other: 1 };
      ['id', 'name', 'spec', 'serial', 'room', 'level', 'qty', 'fpp_no', 'request_date', 'description'].forEach(function (k) { body[k] = el[k].value; });
      oBtn.disabled = true;
      show(oErr, false);
      fetch('/api/repair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-CSRF-Token': csrf },
        credentials: 'same-origin',
        body: JSON.stringify(body)
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (json) { return { res: res, json: json }; });
      }).then(function (r) {
        oBtn.disabled = false;
        if (r.res.ok) {
          if (win) { win.location.href = r.json.url; }
          window.location.reload();
          return;
        }
        if (win) { win.close(); }
        oFail(r.res.status === 419 || r.res.status === 401 ? 'Sesi berakhir. Muat ulang halaman lalu masuk lagi.' : (r.json.error || 'Gagal menyimpan. Coba lagi.'));
      }).catch(function () {
        oBtn.disabled = false;
        if (win) { win.close(); }
        oFail('Tidak bisa terhubung ke server. Coba lagi.');
      });
    });
  }

  // ------------------------------------------------------------ hapus massal: ganti jenis data = muat ulang pilihan filter

  var bulkTarget = document.querySelector('[data-bulk-target]');
  if (bulkTarget) {
    bulkTarget.addEventListener('change', function () {
      var form = bulkTarget.form;
      ['preview', 'status', 'cohort', 'level'].forEach(function (n) { if (form.elements[n]) { form.elements[n].disabled = true; } });
      form.submit();
    });
  }

  // ------------------------------------------------------------ cetak banyak form serah terima

  var printBar = document.querySelector('[data-print-bar]');
  if (printBar) {
    var pAll = document.querySelector('[data-pick-all]');
    var picks = Array.prototype.slice.call(document.querySelectorAll('[data-pick]'));
    var pFilterBtn = printBar.querySelector('[data-print-filter]');
    var pd = printBar.dataset;
    var pTotal = parseInt(pd.filterTotal, 10) || 0;
    var pLimit = parseInt(pd.limit, 10) || 100;
    var pFilter = false;
    var pPicked = function () { return picks.filter(function (b) { return b.checked; }); };
    var pUpdate = function () {
      var sel = pPicked();
      if (sel.length < picks.length) { pFilter = false; }
      pAll.checked = picks.length > 0 && sel.length === picks.length;
      pAll.indeterminate = sel.length > 0 && sel.length < picks.length;
      show(printBar, sel.length > 0);
      var n = pFilter ? pTotal : sel.length;
      printBar.querySelector('[data-print-count]').textContent = (pFilter ? 'Semua ' + num(n) + ' hasil filter dipilih' : num(n) + ' dipilih') + ' untuk dicetak.';
      show(pFilterBtn, !pFilter && sel.length === picks.length && pTotal > picks.length);
    };
    picks.forEach(function (b) { b.addEventListener('change', pUpdate); });
    pAll.addEventListener('change', function () { picks.forEach(function (b) { b.checked = pAll.checked; }); pUpdate(); });
    pFilterBtn.addEventListener('click', function () { pFilter = true; pUpdate(); });
    printBar.querySelector('[data-print-clear]').addEventListener('click', function () {
      picks.forEach(function (b) { b.checked = false; });
      pFilter = false;
      pUpdate();
    });
    printBar.querySelector('[data-print-go]').addEventListener('click', function () {
      if (!pFilter) {
        window.open('/admin/handover?ids=' + pPicked().map(function (b) { return b.value; }).join(','), '_blank', 'noopener');
        return;
      }
      var parts = Math.ceil(pTotal / pLimit);
      var url = function (p) { return '/admin/handover?' + pd.query + '&part=' + p; };
      if (parts <= 1) { window.open(url(1), '_blank', 'noopener'); return; }
      var links = '';
      for (var p = 1; p <= parts; p++) {
        links += '<a class="btn btn-light text-start" target="_blank" rel="noopener" href="' + esc(url(p)) + '"><i class="ri-printer-line me-2"></i>Bagian ' + p
          + ' <span class="text-secondary">(form ' + num((p - 1) * pLimit + 1) + '–' + num(Math.min(p * pLimit, pTotal)) + ')</span></a>';
      }
      Swal.fire(extend({
        title: 'Cetak ' + num(pTotal) + ' form',
        html: '<p>Maksimal ' + pLimit + ' form per cetak, jadi dibagi menjadi ' + parts + ' bagian (urut nama). Buka dan cetak satu per satu:</p><div class="d-grid gap-2">' + links + '</div>',
        showConfirmButton: false,
        showCloseButton: true
      }, SWAL_COLORS));
    });
    pUpdate();
  }

  // ------------------------------------------------------------ kembalikan barang

  var returnModal = document.getElementById('return-modal');
  document.querySelectorAll('[data-return]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var d = JSON.parse(btn.dataset.return);
      var form = returnModal.querySelector('form');
      var text = returnModal.querySelector('[data-return-text]');
      form.reset();
      form.elements.id.value = d.id;
      form.elements.returned_at.min = d.since;
      text.innerHTML = esc(text.dataset.what || 'Barang') + ' <strong>' + esc(d.label) + '</strong> dikembalikan oleh <strong>' + esc(d.holder) + '</strong>.';
      bootstrap.Modal.getOrCreateInstance(returnModal).show();
    });
  });

  // ------------------------------------------------------------ pinjamkan laptop / Chromebook

  var form = document.getElementById('assign-form');
  if (!form) { return; }
  var W = words(form);
  var modalEl = document.getElementById('assign-modal');
  var hIn = document.getElementById('as-holder');
  var iIn = document.getElementById('as-item');
  var errorBox = form.querySelector('[data-assign-error]');
  var submitBtn = form.querySelector('button[type="submit"]');
  var state = { holder: null, item: null, hItems: [], iItems: [], autoLabel: '' };

  function resetAssign() {
    form.reset();
    [hIn, iIn].forEach(function (i) { i.acReset(); });
    form.querySelectorAll('input[data-ac="model"]').forEach(function (i) { i.acReset(); });
    state.holder = state.item = null;
    state.hItems = state.iItems = [];
    state.autoLabel = '';
    show(errorBox, false);
    refresh();
  }

  function setPick(kind, value) {
    state[kind] = value;
    form.elements[kind === 'holder' ? 'holder_id' : 'item_id'].value = value ? value.id : '';
    refresh();
  }

  function refresh() {
    var p = state.holder, i = state.item;
    var hq = hIn.value.trim(), iq = iIn.value.trim();
    var keep = {
      return_old: !!(form.elements.return_old && form.elements.return_old.checked),
      transfer: !!(form.elements.transfer && form.elements.transfer.checked)
    };

    // Peminjam
    var hBox = form.querySelector('[data-picked="holder"]');
    if (p) {
      var html = '<div><strong>' + esc(p.name) + '</strong> <span class="text-secondary">' + esc([p.grade ? 'Kelas ' + p.grade : '', p.level, p.code, p.cohort ? 'Angkatan ' + p.cohort : '', p.status_label].filter(Boolean).join(' · ')) + '</span></div>';
      if (p.out) {
        html += '<div class="text-danger small mt-1"><i class="ri-error-warning-line me-1"></i>' + esc(cap(W.who)) + ' berstatus ' + esc(p.status_label) + '. Ubah statusnya di Data ' + esc(cap(W.who)) + ' bila memang aktif lagi.</div>';
      }
      if (p.item_label && (!i || i.id !== p.item_id)) {
        html += '<div class="form-check small mt-2"><input class="form-check-input" type="checkbox" id="as-return-old" name="return_old" value="1">'
          + '<label class="form-check-label" for="as-return-old">Masih memegang <strong>' + esc(p.item_label) + '</strong>. Satu ' + esc(W.who) + ' hanya satu ' + esc(W.what) + ': catat ' + esc(p.item_label) + ' dikembalikan (Tersedia) pada tanggal serah ini.</label></div>';
      }
      hBox.innerHTML = html;
    }
    show(hBox, !!p);
    show(form.querySelector('[data-new="holder"]'), !p && !!hq && !exactMatch('holder', state.hItems, hq));

    // Barang
    var iBox = form.querySelector('[data-picked="item"]');
    if (i) {
      var h = '<div><strong>' + esc(i.label) + '</strong> <span class="text-secondary">' + esc([(i.brand + ' ' + i.model).trim(), i.serial ? 'SN ' + i.serial : ''].filter(Boolean).join(' · ')) + '</span></div>';
      if (i.spec) { h += '<div class="small text-secondary">' + esc(i.spec) + '</div>'; }
      if (['repair', 'broken', 'lost', 'disposed'].indexOf(i.status) !== -1) {
        h += '<div class="text-danger small mt-1"><i class="ri-error-warning-line me-1"></i>Status ' + esc(i.status_label) + '. Ubah status di Data ' + esc(W.what) + ' dulu bila sudah bisa dipakai.</div>';
      } else if (i.holder && p && i.holder_id === p.id) {
        h += '<div class="text-danger small mt-1"><i class="ri-error-warning-line me-1"></i>Sudah dipegang ' + esc(W.who) + ' ini sejak ' + esc(i.since) + '.</div>';
      } else if (i.holder) {
        h += '<div class="form-check small mt-2"><input class="form-check-input" type="checkbox" id="as-transfer" name="transfer" value="1">'
          + '<label class="form-check-label" for="as-transfer">Masih dipegang <strong>' + esc(i.holder) + '</strong> sejak ' + esc(i.since) + '. Pindahkan ke ' + esc(W.who) + ' ini (riwayat lama ditutup pada tanggal serah).</label></div>';
      } else {
        h += '<div class="small text-success mt-1"><i class="ri-checkbox-circle-line me-1"></i>Tersedia</div>';
      }
      iBox.innerHTML = h;
    }
    show(iBox, !!i);
    var newItem = !i && !!iq && !exactMatch('item', state.iItems, iq);
    show(form.querySelector('[data-new="item"]'), newItem);
    var label = field(form.querySelector('[data-new="item"]'), 'label');
    if (newItem && (!label.value || label.value === state.autoLabel)) {
      label.value = state.autoLabel = iq;
    }
    Object.keys(keep).forEach(function (k) { if (form.elements[k]) { form.elements[k].checked = keep[k]; } });
  }

  hIn.addEventListener('ac:pick', function (e) { setPick('holder', e.detail); });
  hIn.addEventListener('ac:clear', function () { setPick('holder', null); });
  hIn.addEventListener('ac:results', function (e) { state.hItems = e.detail.items; refresh(); });
  hIn.addEventListener('input', refresh);
  iIn.addEventListener('ac:pick', function (e) { setPick('item', e.detail); });
  iIn.addEventListener('ac:clear', function () { setPick('item', null); });
  iIn.addEventListener('ac:results', function (e) { state.iItems = e.detail.items; refresh(); });
  iIn.addEventListener('input', refresh);

  function collect() {
    var data = {
      cat: form.dataset.cat,
      assigned_at: form.elements.assigned_at.value,
      condition_out: form.elements.condition_out.value,
      note: form.elements.note.value,
      transfer: !!(form.elements.transfer && form.elements.transfer.checked),
      return_old: !!(form.elements.return_old && form.elements.return_old.checked)
    };
    if (state.holder) {
      data.holder_id = state.holder.id;
    } else {
      var hb = form.querySelector('[data-new="holder"]');
      data.holder = { name: hIn.value, code: field(hb, 'code').value };
      ['level_id', 'cohort', 'grade'].forEach(function (k) { if (field(hb, k)) { data.holder[k] = field(hb, k).value; } });
    }
    if (state.item) {
      data.item_id = state.item.id;
    } else {
      var box = form.querySelector('[data-new="item"]');
      data.item = { label: field(box, 'label').value, serial: field(box, 'serial').value };
      SPEC.forEach(function (k) { var f = field(box, k); if (f) { data.item[k] = f.value; } });
    }
    return data;
  }

  function fail(message) {
    errorBox.textContent = message;
    show(errorBox, true);
    errorBox.scrollIntoView({ block: 'nearest' });
  }

  function send(data) {
    submitBtn.disabled = true;
    show(errorBox, false);
    fetch('/api/assign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-CSRF-Token': csrf },
      credentials: 'same-origin',
      body: JSON.stringify(data)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (json) { return { res: res, json: json }; });
    }).then(function (r) {
      if (r.res.ok) {
        window.location.href = form.dataset.back;
        return;
      }
      submitBtn.disabled = false;
      if (r.res.status === 409 && (r.json.conflict === 'item_held' || r.json.conflict === 'holder_holds')) {
        var held = r.json.conflict === 'item_held';
        Swal.fire(extend({
          title: held ? 'Pindahkan ' + W.what + '?' : 'Kembalikan ' + W.what + ' lama?',
          text: r.json.error + (held ? ' Riwayatnya ditutup pada tanggal serah ini.' : ' ' + W.what + ' lama dicatat kembali (Tersedia) pada tanggal serah ini.'),
          icon: 'warning',
          showCancelButton: true,
          confirmButtonText: held ? 'Ya, pindahkan' : 'Ya, kembalikan',
          cancelButtonText: 'Batal'
        }, SWAL_COLORS)).then(function (x) {
          if (!x.isConfirmed) { return; }
          data[held ? 'transfer' : 'return_old'] = true;
          var box = form.elements[held ? 'transfer' : 'return_old'];
          if (box) { box.checked = true; }
          send(data);
        });
        return;
      }
      fail(r.res.status === 419 || r.res.status === 401 ? 'Sesi berakhir. Muat ulang halaman lalu masuk lagi.' : (r.json.error || 'Gagal menyimpan. Coba lagi.'));
    }).catch(function () {
      submitBtn.disabled = false;
      fail('Tidak bisa terhubung ke server. Coba lagi.');
    });
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    // Nama/label yang diketik persis sama dengan data yang ada dianggap memilih data itu.
    if (!state.holder && exactMatch('holder', state.hItems, hIn.value)) { hIn.acPick(exactMatch('holder', state.hItems, hIn.value)); }
    if (!state.item && exactMatch('item', state.iItems, iIn.value)) { iIn.acPick(exactMatch('item', state.iItems, iIn.value)); }
    var hb = form.querySelector('[data-new="holder"]');
    if (!hIn.value.trim()) { fail('Isi nama ' + W.who + '.'); hIn.focus(); return; }
    if (!state.holder && field(hb, 'level_id') && !field(hb, 'level_id').value) { fail('Pilih jenjang untuk ' + W.who + ' baru.'); field(hb, 'level_id').focus(); return; }
    if (!iIn.value.trim()) { fail('Isi label atau serial number ' + W.what + '.'); iIn.focus(); return; }
    if (!state.item) {
      var box = form.querySelector('[data-new="item"]');
      var missing = ['label', 'brand', 'model'].filter(function (k) { return !field(box, k).value.trim(); });
      if (missing.length) { fail(W.what + ' baru: isi Label, Brand, dan Merk/Type (atau pilih dari Master).'); field(box, missing[0]).focus(); return; }
    }
    if (!form.elements.assigned_at.value) { fail('Isi tanggal serah.'); return; }
    send(collect());
  });

  document.querySelectorAll('[data-assign-open]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      resetAssign();
      bootstrap.Modal.getOrCreateInstance(modalEl).show();
    });
  });
  modalEl.addEventListener('shown.bs.modal', function () {
    (state.holder ? iIn : hIn).focus();
  });

  var prefill = document.querySelector('[data-assign-prefill]');
  if (prefill) {
    var pf = JSON.parse(prefill.dataset.assignPrefill);
    resetAssign();
    if (pf.holder) { hIn.value = pf.holder.name; hIn.dataset.picked = '1'; setPick('holder', pf.holder); }
    if (pf.item) { iIn.value = pf.item.label; iIn.dataset.picked = '1'; setPick('item', pf.item); }
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
    if (window.history.replaceState) { window.history.replaceState(null, '', form.dataset.back); }
  }
})();
