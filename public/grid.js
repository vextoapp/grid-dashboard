// The plan picker remembers the last plan and reopens it on a bare visit.
(() => {
  try {
    const f = document.querySelector('.picker');
    if (!f) return;
    if (!location.search && localStorage.getItem('grid-plan')) location.replace('/?' + localStorage.getItem('grid-plan'));
    f.addEventListener('submit', () => localStorage.setItem('grid-plan', new URLSearchParams(new FormData(f)).toString()));
  } catch {}
})();

document.documentElement.classList.add('js');

// A switch shows the view named by aria-controls on the pressed button and hides the others.
const setupSwitch = (root) => {
  const buttons = [...root.querySelectorAll('.switch button')].filter((b) => document.getElementById(b.getAttribute('aria-controls')));
  const show = (id) => buttons.forEach((b) => {
    const on = b.getAttribute('aria-controls') === id;
    b.setAttribute('aria-pressed', String(on));
    document.getElementById(b.getAttribute('aria-controls')).hidden = !on;
  });
  buttons.forEach((b) => b.addEventListener('click', () => show(b.getAttribute('aria-controls'))));
  const start = root.querySelector('.switch button[aria-pressed="true"]') ?? buttons[0];
  if (start) show(start.getAttribute('aria-controls'));
};

// The detail chart: price, renewable share or CO2, one at a time. Without JS all three show.
(() => {
  const details = document.querySelector('#details');
  if (details) setupSwitch(details);
})();

// The power card: a switch between the two views, tap highlights and a station panel. Without it, both views show.
(() => {
  const card = document.querySelector('#power .power-card');
  if (!card) return;

  // Roving tabindex: the group is one tab stop; arrows, Home and End move between its items.
  const rove = (items) => items.forEach((item) => item.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    const i = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : step && items.indexOf(item) + step;
    if (!items[i]) return;
    e.preventDefault();
    item.tabIndex = -1;
    items[i].tabIndex = 0;
    items[i].focus();
  }));

  setupSwitch(card);

  // CSS highlights on hover and focus; a tap marks the band for phones.
  // There are two flows (phone and wide layouts; CSS shows one), each with its own highlight and tab stop.
  const flows = card.querySelectorAll('.flow');
  flows.forEach((flow) => flow.addEventListener('click', (e) => {
    const band = e.target.closest('.band');
    flow.querySelectorAll('.band.hl').forEach((b) => b !== band && b.classList.remove('hl'));
    band?.classList.toggle('hl');
  }));

  // Stations become buttons that fill the panel under the map.
  const info = card.querySelector('.stn-info');
  const stations = [...card.querySelectorAll('.map .stn')];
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
  rove([...card.querySelectorAll('.map [tabindex]')]); // stations, arrows and the rooftop patch
  flows.forEach((flow) => rove([...flow.querySelectorAll('.band')]));
  stations.forEach((stn) => {
    stn.setAttribute('role', 'button');
    stn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(stn); }
    });
  });
})();
