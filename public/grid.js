// The power card: a switch between the two views, tap highlights and a station panel. Without it, both views show.
(() => {
  const card = document.querySelector('#power .power-card');
  if (!card) return;
  document.documentElement.classList.add('js');

  const buttons = card.querySelectorAll('.switch button');
  const show = (id) => buttons.forEach((b) => {
    const on = b.getAttribute('aria-controls') === id;
    b.setAttribute('aria-pressed', String(on));
    document.getElementById(b.getAttribute('aria-controls')).hidden = !on;
  });
  buttons.forEach((b) => b.addEventListener('click', () => show(b.getAttribute('aria-controls'))));
  show('power-flow');

  // CSS highlights on hover and focus; a tap marks the band for phones.
  const flow = card.querySelector('.flow');
  flow?.addEventListener('click', (e) => {
    const band = e.target.closest('.band');
    flow.querySelectorAll('.band.hl').forEach((b) => b !== band && b.classList.remove('hl'));
    band?.classList.toggle('hl');
  });

  // Stations become buttons that fill the panel under the map.
  const info = card.querySelector('.stn-info');
  const stations = card.querySelectorAll('.map .stn');
  const pick = (stn) => {
    const label = stn.getAttribute('aria-label');
    const cut = label.indexOf(', ');
    const name = document.createElement('strong');
    name.textContent = label.slice(0, cut);
    const rest = label.slice(cut + 2);
    info.replaceChildren(name, ' ' + rest[0].toUpperCase() + rest.slice(1));
    info.hidden = false;
    stations.forEach((s) => s.classList.toggle('sel', s === stn));
  };
  // Hit circles overlap, so a tap picks the nearest dot, not the one on top.
  const map = card.querySelector('.map');
  map?.addEventListener('click', (e) => {
    if (!e.target.closest('.stn')) return;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(map.getScreenCTM().inverse());
    let best, gap = Infinity;
    stations.forEach((stn) => {
      const d = stn.querySelector('.dot');
      const g = Math.hypot(d.cx.baseVal.value - pt.x, d.cy.baseVal.value - pt.y) - d.r.baseVal.value;
      if (g < gap) { gap = g; best = stn; }
    });
    pick(best);
  });
  stations.forEach((stn) => {
    stn.setAttribute('role', 'button');
    stn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(stn); }
    });
  });
})();
