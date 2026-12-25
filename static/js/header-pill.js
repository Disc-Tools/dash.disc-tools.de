/* Header behaviour from disc-tools.de: sticky + blur, floating pill on scroll */
(() => {
  const headers = [...new Set(document.querySelectorAll(
    'header.site-header, header.docs-header, header.top, body > header, .partner-header'))];
  if (!headers.length) return;
  headers.forEach(h => h.classList.add('uheader'));
  let isPill = false, scheduled = false;
  function update() {
    isPill = isPill ? window.scrollY >= 32 : window.scrollY > 64;
    headers.forEach(h => h.classList.toggle('is-pill', isPill));
    scheduled = false;
  }
  window.addEventListener('scroll', () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(update);
  }, { passive: true });
  update();
})();
