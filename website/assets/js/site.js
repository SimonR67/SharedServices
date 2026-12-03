/* Papaya Services — tiny progressive enhancement. The site works without JavaScript. */
(function () {
  var toggle = document.querySelector('.nav-toggle');
  var nav = document.getElementById('primary-nav');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
    });
  }
  // Desktop dropdowns: make them keyboard-friendly (hover/focus-within already handled in CSS)
  document.querySelectorAll('.has-sub > .sub-toggle').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var li = btn.parentElement;
      var open = li.classList.toggle('open');
      btn.setAttribute('aria-expanded', String(open));
    });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      document.querySelectorAll('.has-sub.open').forEach(function (li) {
        li.classList.remove('open');
        li.firstElementChild.setAttribute('aria-expanded', 'false');
      });
      if (nav) { nav.classList.remove('open'); if (toggle) toggle.setAttribute('aria-expanded', 'false'); }
    }
  });
  var y = document.getElementById('year');
  if (y) y.textContent = new Date().getFullYear();
})();
