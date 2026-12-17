/*
 * Tampilan popup modern (v2.8.0): SweetAlert2 dan toast. Aktif hanya bila <html data-popup="modern">, yang diatur
 * di Pengaturan > Identitas & SSL > Tampilan popup. Pilih "Klasik" di sana untuk kembali ke tampilan lama; file ini
 * lalu tidak melakukan apa pun. Gayanya ada di css/popup.css (semua aturan diawali html[data-popup="modern"]).
 * Dimuat setelah SweetAlert2 dan sebelum ipeka.js (lihat scripts/copy-vendor.mjs).
 */
window.IpekaPopup = (function () {
  'use strict';

  if (document.documentElement.dataset.popup !== 'modern' || typeof Swal === 'undefined') { return null; }

  var ICONS = {
    warning: 'ri-error-warning-line',
    error: 'ri-close-circle-line',
    success: 'ri-check-line',
    info: 'ri-information-line',
    question: 'ri-question-line'
  };
  var DANGER = /^#?(b42318|931c13|dc3545)$/i;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Tombol memakai kelas Bootstrap situs (bukan warna inline SweetAlert), Batal di kiri seperti footer modal.
  // customClass ditimpa utuh oleh opsi pemanggil, jadi digabung manual di fire() di bawah.
  var CLASSES = { popup: 'ip-swal', cancelButton: 'btn btn-light', denyButton: 'btn btn-outline-danger', input: 'form-control', validationMessage: 'ip-swal-error' };
  var Modern = Swal.mixin({
    buttonsStyling: false,
    reverseButtons: true,
    showClass: { popup: reduce ? '' : 'ip-swal-in', backdrop: 'swal2-backdrop-show' },
    hideClass: { popup: reduce ? '' : 'ip-swal-out', backdrop: 'swal2-backdrop-hide' },
    customClass: CLASSES
  });
  var baseFire = Modern.fire;
  Modern.fire = function (opts) {
    if (!opts || typeof opts !== 'object') { return baseFire.apply(this, arguments); }
    var o = Object.assign({}, opts);
    // Warna lama (confirmButtonColor merah = aksi berbahaya) diterjemahkan ke kelas tombol.
    var danger = DANGER.test(String(o.confirmButtonColor || ''));
    o.customClass = Object.assign({}, CLASSES, o.customClass, { confirmButton: 'btn ' + (danger ? 'btn-danger' : 'btn-primary') });
    if (o.input === 'select') { o.customClass.input = 'form-select'; }
    // Aksi berbahaya: fokus awal di Batal, supaya Enter tidak langsung menghapus.
    if (danger && o.showCancelButton && o.focusCancel === undefined) { o.focusCancel = true; }
    if (o.icon && !o.iconHtml && ICONS[o.icon]) { o.iconHtml = '<i class="' + ICONS[o.icon] + '" aria-hidden="true"></i>'; }
    delete o.confirmButtonColor; delete o.cancelButtonColor;
    return baseFire.call(this, o);
  };
  window.Swal = Modern;

  var TOAST = {
    success: ['ri-checkbox-circle-line', 'status'],
    danger: ['ri-error-warning-line', 'alert'],
    warning: ['ri-alert-line', 'alert'],
    info: ['ri-information-line', 'status']
  };

  function toast(message, type) {
    var kind = TOAST[type] ? type : 'success';
    var box = document.querySelector('.ip-toasts');
    if (!box) {
      box = document.createElement('div');
      box.className = 'ip-toasts';
      document.body.appendChild(box);
    }
    var el = document.createElement('div');
    el.className = 'toast ip-toast ip-toast-' + kind;
    el.setAttribute('role', TOAST[kind][1]);
    el.setAttribute('aria-atomic', 'true');
    var icon = document.createElement('span');
    icon.className = 'ip-toast-icon';
    icon.innerHTML = '<i class="' + TOAST[kind][0] + '" aria-hidden="true"></i>';
    var body = document.createElement('div');
    body.className = 'ip-toast-body';
    body.textContent = message;
    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'ip-toast-close';
    close.setAttribute('data-bs-dismiss', 'toast');
    close.setAttribute('aria-label', 'Tutup');
    close.innerHTML = '<i class="ri-close-line" aria-hidden="true"></i>';
    el.appendChild(icon); el.appendChild(body); el.appendChild(close);
    box.appendChild(el);
    el.addEventListener('hidden.bs.toast', function () { el.remove(); });
    // Pesan gagal tetap terbaca lebih lama.
    new bootstrap.Toast(el, { delay: kind === 'danger' ? 6000 : 3500 }).show();
  }

  /** Konfirmasi umum (form[data-confirm]); pengganti window.confirm. */
  function confirm(text) {
    return Modern.fire({
      icon: 'question',
      title: 'Lanjutkan?',
      text: text,
      showCancelButton: true,
      confirmButtonText: 'Ya, lanjutkan',
      cancelButtonText: 'Batal'
    }).then(function (r) { return r.isConfirmed; });
  }

  return { toast: toast, confirm: confirm };
})();
