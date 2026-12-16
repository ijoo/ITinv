/* Halaman cetak (form serah terima, FPP): nama yang diketik di toolbar diingat di browser ini dan diisikan
   ke dokumen, tombol cetak, dan pengecilan otomatis isi halaman yang lebih tinggi dari kertasnya. */
(function () {
  'use strict';
  // Kolom toolbar: id="hv-officer" (form serah terima, mengisi [data-officer]) atau data-keep="nama" (mengisi [data-show="nama"]).
  var fields = Array.prototype.slice.call(document.querySelectorAll('#hv-officer, [data-keep]'));

  function fit() {
    document.querySelectorAll('.hv-page').forEach(function (page) {
      var inner = page.querySelector('.hv-inner');
      var cs = window.getComputedStyle(page);
      var room = page.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      inner.style.transform = '';
      inner.style.width = '';
      var need = inner.scrollHeight;
      if (need > room && room > 0) {
        var r = Math.max(0.6, room / need);
        inner.style.transform = 'scale(' + r + ')';
        inner.style.width = (100 / r) + '%';
      }
    });
  }
  function key(input) { return input.dataset.keep ? 'it-' + input.dataset.keep : 'it-handover-officer'; }
  function targets(input) { return document.querySelectorAll(input.dataset.keep ? '[data-show="' + input.dataset.keep + '"]' : '[data-officer]'); }
  function fill(input) {
    targets(input).forEach(function (el) { el.textContent = input.value.trim(); });
  }
  fields.forEach(function (input) {
    try { input.value = window.localStorage.getItem(key(input)) || ''; } catch (e) { /* penyimpanan diblokir */ }
    fill(input);
    input.addEventListener('input', function () {
      fill(input);
      fit();
      try { window.localStorage.setItem(key(input), input.value.trim()); } catch (e) { /* abaikan */ }
    });
  });
  fit();
  window.addEventListener('load', fit);
  window.addEventListener('beforeprint', fit);
  if (document.fonts && document.fonts.ready) { document.fonts.ready.then(fit); }
  document.querySelector('[data-print]').addEventListener('click', function () { fit(); window.print(); });
})();
