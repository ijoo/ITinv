/* IPEKA UI — perilaku bersama (dari kit _ipeka-ui versi PHP). */
window.Ipeka = (function () {
  'use strict';

  var csrf = (document.querySelector('meta[name="csrf-token"]') || {}).content || '';
  var chartColors = ['#034EA2', '#FFCB05', '#2EA3DC', '#E96E24', '#102245'];

  function toast(message, type) {
    if (window.IpekaPopup) { return window.IpekaPopup.toast(message, type); } // tampilan modern (js/popup.js)
    var box = document.querySelector('.ip-toasts');
    if (!box) {
      box = document.createElement('div');
      box.className = 'ip-toasts';
      document.body.appendChild(box);
    }
    var el = document.createElement('div');
    el.className = 'toast align-items-center border-0 text-bg-' + (type || 'success');
    el.setAttribute('role', 'status');
    var row = document.createElement('div');
    row.className = 'd-flex';
    var body = document.createElement('div');
    body.className = 'toast-body';
    body.textContent = message;
    row.appendChild(body);
    el.appendChild(row);
    box.appendChild(el);
    el.addEventListener('hidden.bs.toast', function () { el.remove(); });
    new bootstrap.Toast(el, { delay: 3500 }).show();
  }

  function confirmDelete(text) {
    return Swal.fire({
      title: 'Hapus data?',
      text: text || 'Data yang dihapus tidak bisa dikembalikan.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Hapus',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#B42318',
      cancelButtonColor: '#616161'
    }).then(function (r) { return r.isConfirmed; });
  }

  /* Memanggil API JSON dan melempar Error berisi pesan dari server bila gagal. */
  function api(url, data, method) {
    var opts = {
      method: method || (data ? 'POST' : 'GET'),
      headers: { 'Accept': 'application/json', 'X-CSRF-Token': csrf },
      credentials: 'same-origin'
    };
    if (data) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(data);
    }
    return fetch(url, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (json) {
        if (!res.ok) { throw new Error(json.error || 'Terjadi kesalahan. Coba lagi.'); }
        return json;
      });
    });
  }

  /* Tabel: cari, urut, dan halaman, untuk baris yang sudah ada di HTML. */
  function table(el, options) {
    var size = (options && options.pageSize) || Number(el.dataset.pageSize) || 10;
    var tbody = el.tBodies[0];
    var rows = Array.prototype.slice.call(tbody.rows);
    var page = 1;
    var shown = rows;

    var tools = document.createElement('div');
    tools.className = 'ip-table-tools';
    var search = document.createElement('input');
    search.type = 'search';
    search.className = 'form-control';
    search.placeholder = 'Cari…';
    search.setAttribute('aria-label', 'Cari di tabel');
    tools.appendChild(search);

    var foot = document.createElement('div');
    foot.className = 'ip-table-foot';
    var info = document.createElement('span');
    var nav = document.createElement('ul');
    nav.className = 'pagination pagination-sm mb-0';
    foot.appendChild(info);
    foot.appendChild(nav);

    var holder = el.closest('.table-responsive') || el;
    holder.parentNode.insertBefore(tools, holder);
    holder.parentNode.insertBefore(foot, holder.nextSibling);

    function pager(label, target, disabled, active) {
      var li = document.createElement('li');
      li.className = 'page-item' + (disabled ? ' disabled' : '') + (active ? ' active' : '');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'page-link';
      btn.textContent = label;
      btn.disabled = disabled;
      btn.addEventListener('click', function () { page = target; render(); });
      li.appendChild(btn);
      nav.appendChild(li);
    }

    function render() {
      var pages = Math.max(1, Math.ceil(shown.length / size));
      page = Math.min(page, pages);
      var from = (page - 1) * size;
      tbody.textContent = '';
      shown.slice(from, from + size).forEach(function (r) { tbody.appendChild(r); });
      if (!shown.length) {
        var tr = tbody.insertRow();
        var td = tr.insertCell();
        td.colSpan = el.tHead.rows[0].cells.length;
        td.className = 'text-center text-secondary py-4';
        td.textContent = rows.length ? 'Tidak ada hasil.' : 'Belum ada data.';
      }
      info.textContent = shown.length
        ? 'Menampilkan ' + (from + 1) + '–' + Math.min(from + size, shown.length) + ' dari ' + shown.length
        : '';
      nav.textContent = '';
      if (pages > 1) {
        pager('‹', page - 1, page === 1, false);
        for (var i = Math.max(1, page - 2); i <= Math.min(pages, page + 2); i++) { pager(String(i), i, false, i === page); }
        pager('›', page + 1, page === pages, false);
      }
    }

    search.addEventListener('input', function () {
      var q = search.value.trim().toLowerCase();
      shown = rows.filter(function (r) { return r.textContent.toLowerCase().indexOf(q) !== -1; });
      page = 1;
      render();
    });

    Array.prototype.forEach.call(el.tHead.rows[0].cells, function (th, index) {
      if (!th.hasAttribute('data-sortable')) { return; }
      th.addEventListener('click', function () {
        var dir = th.getAttribute('aria-sort') === 'ascending' ? -1 : 1;
        Array.prototype.forEach.call(el.tHead.rows[0].cells, function (c) { c.removeAttribute('aria-sort'); });
        th.setAttribute('aria-sort', dir === 1 ? 'ascending' : 'descending');
        function key(r) { return r.cells[index].dataset.sort || r.cells[index].textContent.trim(); }
        var cmp = function (a, b) { return dir * key(a).localeCompare(key(b), 'id', { numeric: true }); };
        rows.sort(cmp);
        shown = shown.slice().sort(cmp);
        render();
      });
    });

    render();
  }

  function init() {
    // Pesan sekali tampil dan isian form yang gagal: dibaca dari halaman, cookie-nya dihapus di sini.
    document.cookie = 'itinv_flash=; Max-Age=0; path=/; SameSite=Lax';
    document.cookie = 'itinv_reopen=; Max-Age=0; path=/; SameSite=Lax';
    document.querySelectorAll('table[data-ip-table]').forEach(function (el) { table(el); });
    document.querySelectorAll('form[data-confirm-delete]').forEach(function (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        confirmDelete(form.dataset.confirmDelete).then(function (ok) { if (ok) { form.submit(); } });
      });
    });
    document.querySelectorAll('form[data-confirm]').forEach(function (form) {
      form.addEventListener('submit', function (e) {
        if (!window.IpekaPopup) { if (!window.confirm(form.dataset.confirm)) { e.preventDefault(); } return; }
        e.preventDefault();
        window.IpekaPopup.confirm(form.dataset.confirm).then(function (ok) { if (ok) { form.submit(); } });
      });
    });
    var flash = document.querySelector('[data-flash]');
    if (flash) { toast(flash.dataset.flash, flash.dataset.flashType); }
  }
  // Tema Otomatis: ikuti perubahan terang/gelap perangkat saat halaman terbuka (nilai awal dipasang skrip di <head>).
  var root = document.documentElement;
  if (root.dataset.color === 'auto' && window.matchMedia) {
    var dark = window.matchMedia('(prefers-color-scheme: dark)');
    var apply = function () { if (dark.matches) { root.setAttribute('data-bs-theme', 'dark'); } else { root.removeAttribute('data-bs-theme'); } };
    apply();
    if (dark.addEventListener) { dark.addEventListener('change', apply); }
  }
  // Skrip dimuat setelah halaman siap (Next.js afterInteractive), jadi DOMContentLoaded mungkin sudah lewat.
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', init); } else { init(); }

  return { api: api, toast: toast, confirmDelete: confirmDelete, table: table, chartColors: chartColors };
})();
