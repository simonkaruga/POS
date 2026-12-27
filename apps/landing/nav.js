/* Faida landing — shared mobile navigation.
 *
 * index.html carried this inline; the other pages had no hamburger at all, so
 * their nav (marked .hide-mobile) simply vanished below 768px and a phone
 * visitor had no way to move around the site.
 *
 * Defensive on purpose: every page loads this, and not every page has a menu.
 */
(function () {
  'use strict';

  function el(id) { return document.getElementById(id); }

  function setOpen(open) {
    var menu = el('mobile-menu');
    var btn = el('nav-hamburger');
    if (!menu || !btn) return;
    menu.classList.toggle('open', open);
    btn.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    // Stop the page scrolling behind an open overlay.
    document.body.style.overflow = open ? 'hidden' : '';
  }

  window.toggleMobileMenu = function () {
    var menu = el('mobile-menu');
    if (!menu) return;
    setOpen(!menu.classList.contains('open'));
  };

  window.closeMobileMenu = function () { setOpen(false); };

  document.addEventListener('DOMContentLoaded', function () {
    var menu = el('mobile-menu');
    var btn = el('nav-hamburger');
    if (!menu || !btn) return;

    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      window.toggleMobileMenu();
    });

    // Any link closes it, so an in-page anchor does not leave the overlay up.
    menu.addEventListener('click', function (e) {
      if (e.target.closest('a')) window.closeMobileMenu();
    });

    document.addEventListener('click', function (e) {
      if (!menu.classList.contains('open')) return;
      if (menu.contains(e.target) || btn.contains(e.target)) return;
      window.closeMobileMenu();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') window.closeMobileMenu();
    });

    // Rotating to landscape can cross the breakpoint with the menu still open,
    // which would otherwise leave a fixed overlay covering a desktop layout.
    window.addEventListener('resize', function () {
      if (window.innerWidth > 768) window.closeMobileMenu();
    });
  });
})();

/* WhatsApp, one tap from anywhere on the site: how Kenyan shop owners already talk to the people they buy from. */
(function () {
  'use strict';
  var NUMBER = '254797033513';
  document.addEventListener('DOMContentLoaded', function () {
    if (document.getElementById('wa-float')) return;
    var a = document.createElement('a');
    a.id = 'wa-float';
    a.href = 'https://wa.me/' + NUMBER + '?text=' + encodeURIComponent('Habari, I have a question about Faida POS');
    a.target = '_blank';
    a.rel = 'noopener';
    a.setAttribute('aria-label', 'Chat with Faida on WhatsApp. We reply within two hours, Monday to Saturday, 8am to 8pm.');
    a.title = 'WhatsApp us: reply within 2 hours, Mon–Sat 8am–8pm';
    a.innerHTML =
      '<svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true" fill="currentColor"><path d="M16 3C9 3 3.3 8.6 3.3 15.6c0 2.5.7 4.8 2 6.8L3.2 29l6.8-2.1c1.9 1 4 1.6 6.1 1.6 7 0 12.7-5.7 12.7-12.7S23 3 16 3zm0 23.2c-2 0-3.9-.6-5.5-1.6l-.4-.2-4 1.2 1.2-3.9-.3-.4a10.4 10.4 0 0 1-1.7-5.7C5.3 9.9 10.1 5.3 16 5.3s10.5 4.7 10.5 10.4S21.9 26.2 16 26.2zm5.8-7.8c-.3-.2-1.9-.9-2.2-1-.3-.1-.5-.2-.7.2l-1 1.2c-.2.2-.4.2-.7.1-.3-.2-1.3-.5-2.5-1.6-.9-.8-1.6-1.8-1.7-2.1-.2-.3 0-.5.1-.6l.5-.6.3-.5c.1-.2 0-.4 0-.6l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.2 1.1-1.2 2.8s1.2 3.2 1.4 3.4c.2.2 2.4 3.6 5.7 5 .8.4 1.4.6 1.9.7.8.3 1.5.2 2.1.1.6-.1 1.9-.8 2.2-1.5.3-.8.3-1.4.2-1.5-.1-.2-.3-.3-.6-.4z"/></svg>' +
      '<span class="wa-text">WhatsApp us</span>';
    var css = document.createElement('style');
    css.textContent =
      '#wa-float{position:fixed;right:18px;bottom:18px;z-index:60;display:inline-flex;align-items:center;gap:10px;padding:12px 18px 12px 14px;' +
      'border-radius:999px;background:#25d366;color:#06301c;font:700 15px/1 system-ui,-apple-system,"Segoe UI",sans-serif;text-decoration:none;' +
      'box-shadow:0 12px 30px -10px rgba(6,48,28,.55);transition:transform .4s cubic-bezier(.16,1,.3,1),box-shadow .4s}' +
      '#wa-float:hover{transform:translateY(-3px);box-shadow:0 18px 36px -12px rgba(6,48,28,.6)}' +
      '#wa-float:focus-visible{outline:3px solid #0b3d2e;outline-offset:3px}' +
      '@media (max-width:520px){#wa-float{padding:14px;right:14px;bottom:14px}#wa-float .wa-text{display:none}}' +
      '@media print{#wa-float{display:none}}';
    document.head.appendChild(css);
    document.body.appendChild(a);
  });
})();
