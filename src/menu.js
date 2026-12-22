// Start menu: what to drive, where to start, which way to go. The city behind it shows the chosen place.
import { $, bullet, headOf, LINEC } from './hud.js';
import { passes, PLACES, startsAt } from './places.js';
import { shortName } from './tracks.js';

const ICON = {
  subway: '<rect x="9" y="5" width="30" height="34" rx="7"/><rect x="14" y="11" width="20" height="12" rx="2" class="g"/><circle cx="15" cy="31" r="2.4" class="g"/><circle cx="33" cy="31" r="2.4" class="g"/><path d="M12 45l4-5h16l4 5" class="l"/>',
  tram: '<path d="M18 4h12M24 4v6" class="l"/><rect x="11" y="9" width="26" height="31" rx="6"/><rect x="15" y="15" width="18" height="13" rx="2" class="g"/><circle cx="17" cy="34" r="2.2" class="g"/><circle cx="31" cy="34" r="2.2" class="g"/><path d="M8 45h32" class="l"/>',
  bus: '<rect x="8" y="7" width="32" height="32" rx="5"/><rect x="12" y="14" width="24" height="13" rx="2" class="g"/><circle cx="14" cy="33" r="2.2" class="g"/><circle cx="34" cy="33" r="2.2" class="g"/><path d="M14 39v5M34 39v5" class="w"/>',
};
const MODES = [['subway', 'Subway', 'Easiest to drive'], ['tram', 'Streetcar', 'On city streets'], ['bus', 'Bus', 'You can steer']];

export class Menu {
  /** hooks: start({ path, k, roam }), look(place), resume() */
  constructor(net, hooks) {
    this.net = net; this.hooks = hooks; this.mode = 'subway'; this.place = PLACES[0]; this.way = 0; this.roam = false; this.base = null; this.started = false;
    $('#intro').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset; if (d.play) this.pick({ roam: d.play === 'roam', mode: d.play === 'roam' && !this.roam ? 'bus' : this.mode }); else if (d.mode) this.pick({ mode: d.mode }); else if (d.place) this.pick({ place: PLACES.find((p) => p.id === d.place) }); else if (d.way) this.pick({ way: +d.way }); });
    $('#mMap').addEventListener('click', (e) => { let best = null; for (const p of this.places()) { const [x, y] = this.at(p.x, p.z), d = Math.hypot(x - e.offsetX, y - e.offsetY); if (d < 26 && (!best || d < best.d)) best = { d, p }; } if (best) this.pick({ place: best.p }); });
    $('#go').onclick = () => this.go(); $('#resume').onclick = () => hooks.resume(); addEventListener('resize', () => this.map()); this.pick({});
  }
  places() { return PLACES.filter((p) => startsAt(this.net, this.mode, p).length); }
  pick(c) {
    const was = this.place; if (c.roam !== undefined) this.roam = c.roam; if (c.mode) this.mode = c.mode; if (c.place) this.place = c.place; const ok = this.places(); if (!ok.includes(this.place)) this.place = ok[0]; this.way = c.way ?? 0; this.ways = startsAt(this.net, this.mode, this.place);
    const act = document.activeElement?.dataset, sel = act && (act.play ? `[data-play="${act.play}"]` : act.mode ? `[data-mode="${act.mode}"]` : act.place ? `[data-place="${act.place}"]` : act.way ? `[data-way="${act.way}"]` : null);
    const btn = (k, v, on, html, cls = '') => `<button data-${k}="${v}" aria-pressed="${on}" class="${cls} ${on ? 'on' : ''}">${html}</button>`;
    $('#mPlay').innerHTML = btn('play', 'route', !this.roam, '<b>Drive a route</b><small>Make stops, follow signals</small>') + btn('play', 'roam', this.roam, '<b>Free roam</b><small>Go anywhere, up to 100 km/h</small>'); $('#easyRow').hidden = this.roam; $('#roamRow').hidden = !this.roam; $('#mAll').hidden = !this.started || this.roam; $('#how').innerHTML = this.roam ? '<kbd>W</kbd> go &nbsp; <kbd>S</kbd> brake &nbsp; <kbd>A</kbd> <kbd>D</kbd> steer &nbsp; <kbd>Shift</kbd> turbo' : '<kbd>W</kbd> go &nbsp; <kbd>S</kbd> brake &nbsp; <kbd>Space</kbd> doors &nbsp; <kbd>C</kbd> camera';
    const notes = this.roam ? { subway: 'Race the tunnels', tram: 'Pick any track', bus: 'Drive anywhere' } : {};
    $('#mMode').innerHTML = MODES.map(([k, n, t]) => btn('mode', k, k === this.mode, `<svg viewBox="0 0 48 48" aria-hidden="true">${ICON[k]}</svg><b>${n}</b><small>${notes[k] ?? t}</small>`)).join('');
    $('#mPlace').innerHTML = ok.map((p) => btn('place', p.id, p === this.place, p.short)).join('');
    $('#mWay').innerHTML = this.ways.map((w, i) => { const via = passes(w.path, w.k, this.place.id).slice(0, 3).map((p) => p.short); return btn('way', i, i === this.way, `${bullet(w.path.line, w.path.mode)}<span><b>Toward ${headOf(w.path.head)}</b><small>${via.length ? `Goes past ${via.join(', ')}` : `${w.left} stops`}</small></span>`); }).join('');
    const w = this.ways[this.way]; $('#mFrom').textContent = `You start at ${this.stopName(w)}.`; $('#mName').textContent = this.place.name; $('#mAbout').textContent = this.place.about; if (sel) $(sel)?.focus(); this.map(); if (was !== this.place || !this.looked) { this.looked = true; this.hooks.look(this.place); }
  }
  stopName(w) { const n = shortName(w.path.stops[w.k].n).split(' - ')[0]; return w.path.mode === 'subway' ? `${n} station` : n; }
  go() { const w = this.ways[this.way]; this.started = true; this.hooks.start({ ...w, roam: this.roam }); }
  open() { $('#resume').hidden = !this.started; $('#mAll').hidden = !this.started || this.roam; $('#intro').hidden = false; this.map(); $('#go').focus(); }
  at(x, z) { return [this.ox + x * this.s, this.oz + z * this.s]; }
  map() { // small route map; the lit part of the line is what lies ahead
    const c = $('#mMap'), w = c.clientWidth, h = c.clientHeight; if (!w) return; const d = Math.min(2, devicePixelRatio); c.width = w * d; c.height = h * d; const x = c.getContext('2d'), X0 = -2560, X1 = 980, Z0 = -2960, Z1 = 1420; this.s = Math.min(w / (X1 - X0), h / (Z1 - Z0)); this.ox = w / 2 - ((X0 + X1) / 2) * this.s; this.oz = h / 2 - ((Z0 + Z1) / 2) * this.s; x.scale(d, d); x.fillStyle = '#12161a'; x.fillRect(0, 0, w, h);
    if (this.base) { const { c: b, x0, z0, x1, z1 } = this.base; const [a, q] = this.at(x0, z0); x.drawImage(b, a, q, (x1 - x0) * this.s, (z1 - z0) * this.s); }
    const W = this.ways[this.way], P = W.path, o = {}, line = (a, b) => { x.beginPath(); for (let s = a; s <= b; s += 25) { P.chain.point(s, o); x.lineTo(...this.at(o.x, o.z)); } x.stroke(); }, from = P.stops[W.k].s, col = LINEC[P.line]; x.lineJoin = x.lineCap = 'round'; x.strokeStyle = '#59636b'; x.lineWidth = 3; line(0, from); x.strokeStyle = col; x.lineWidth = 5; line(from, P.len);
    P.chain.point(P.len - 1, o); const [ex, ey] = this.at(o.x, o.z), a = Math.atan2(o.dz, o.dx); x.save(); x.translate(ex, ey); x.rotate(a); x.fillStyle = col; x.beginPath(); x.moveTo(12, 0); x.lineTo(-3, -8); x.lineTo(-3, 8); x.fill(); x.restore();
    for (const p of this.places()) { const [u, v] = this.at(p.x, p.z), on = p === this.place; x.beginPath(); x.arc(u, v, on ? 7 : 4.5, 0, 7); x.fillStyle = on ? '#da251d' : '#f3f4f2'; x.fill(); x.lineWidth = 2; x.strokeStyle = on ? '#fff' : '#12161a'; x.stroke(); }
  }
}
