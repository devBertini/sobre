// Page behaviour: language (PT default, EN on demand or ?lang=en), the top bar's solid state and one reveal
// per block as it enters the view.
(() => {
  'use strict';
  const root = document.documentElement;
  const btn = document.getElementById('lang');
  const nodes = [...document.querySelectorAll('[data-en]')];
  nodes.forEach(n => { n.dataset.pt = n.textContent; });
  const nav = document.querySelector('.bar nav');
  const META = {
    pt: { title: 'Claudio Bertini, engenheiro de software', desc: document.querySelector('meta[name=description]').content, nav: 'Seções', btn: 'EN', aria: 'Read in English', btnLang: 'en' },
    en: { title: 'Claudio Bertini, software engineer', desc: 'Software engineer in Goiânia, Brazil. Rust, Swift, TypeScript and local AI: whole products, from the model to the pixel, measured before claimed.', nav: 'Sections', btn: 'PT', aria: 'Ler em português', btnLang: 'pt-BR' },
  };
  function apply(lang) {
    const en = lang === 'en';
    root.lang = en ? 'en' : 'pt-BR';
    nodes.forEach(n => { n.textContent = en ? n.dataset.en : n.dataset.pt; });
    const m = META[en ? 'en' : 'pt'];
    document.title = m.title;
    document.querySelector('meta[name=description]').content = m.desc;
    nav.setAttribute('aria-label', m.nav);
    btn.textContent = m.btn; btn.setAttribute('aria-label', m.aria); btn.setAttribute('lang', m.btnLang);
    if (window.__field) window.__field.refresh();
    queueMicrotask(paintMotion);
  }
  // pause or resume the moving field (WCAG 2.2.2); reduced motion already holds it still
  const motion = document.getElementById('motion');
  let paused = false;
  try { paused = localStorage.getItem('sobre-paused') === '1'; } catch (e) { /* storage blocked */ }
  function paintMotion() {
    const en = root.lang === 'en';
    motion.textContent = paused ? (en ? 'Resume animation' : 'Retomar animação') : (en ? 'Pause animation' : 'Pausar animação');
  }
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !root.classList.contains("gl")) motion.hidden = true;
  motion.addEventListener('click', () => {
    paused = !paused; if (window.__field) window.__field.pause(paused); paintMotion();
    try { localStorage.setItem('sobre-paused', paused ? '1' : '0'); } catch (e) { /* storage blocked */ }
  });
  if (paused && window.__field) window.__field.pause(true);
  paintMotion();
  const q = new URLSearchParams(location.search).get('lang');
  let lang = q === 'en' || q === 'pt' ? q : null;
  if (!lang) { try { lang = localStorage.getItem('sobre-lang'); } catch (e) { /* storage blocked */ } }
  if (lang !== 'en' && lang !== 'pt') lang = (navigator.language || 'pt').toLowerCase().startsWith('pt') ? 'pt' : 'en';
  if (lang === 'en') apply('en');
  btn.addEventListener('click', () => {
    lang = lang === 'en' ? 'pt' : 'en'; apply(lang);
    try { localStorage.setItem('sobre-lang', lang); } catch (e) { /* storage blocked */ }
  });

  const bar = document.getElementById('bar');
  const onScroll = () => bar.classList.toggle('solid', scrollY > 24);
  addEventListener('scroll', onScroll, { passive: true }); onScroll();

  const still = new URLSearchParams(location.search).has('still') || new URLSearchParams(location.search).has('bench');
  const items = document.querySelectorAll('.rv');
  if (still || !('IntersectionObserver' in window)) { items.forEach(i => i.classList.add('in')); return; }
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px', threshold: .08 });
  items.forEach(i => io.observe(i));
})();
