/* Drawing helpers shared by the games. Everything is generated, there are no image files. */
const Art = (() => {
  /* small seeded random, so a board looks the same every time it is drawn */
  const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  /* closed smooth outline, a slightly wobbly rounded square: `sq` 0 = circle, 1 = nearly square */
  function blob(cx, cy, rx, ry, seed, wobble = 0.05, sq = 0.6, n = 12) {
    const r = rng(seed), p = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = 2 + sq * 4;
      const k = Math.pow(Math.abs(c) ** e + Math.abs(s) ** e, -1 / e) * (1 - wobble * r() * 2);
      p.push([cx + rx * k * c, cy + ry * k * s]);
    }
    const f = v => v.toFixed(1);
    let d = `M${f(p[0][0])} ${f(p[0][1])}`;
    for (let i = 0; i < n; i++) {
      const [a, b, c, e] = [p[(i + n - 1) % n], p[i], p[(i + 1) % n], p[(i + 2) % n]];
      d += `C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)} ${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])} ${f(c[1])}`;
    }
    return d + 'Z';
  }

  /* A walker seen from above, about 56 units wide. Red wears a wide-brimmed hat, Blue a bobble hat. */
  function walker(p) {
    const body = `<rect x="-15" y="2" width="30" height="23" rx="7"/><ellipse rx="27" ry="14"/><circle r="${p ? 14 : 18}" cy="-3"/>`;
    return `<g class="walker p${p}"><g class="halo">${body}</g>
      <rect class="pack" x="-15" y="2" width="30" height="23" rx="7"/><path class="strap" d="M-7 14h14"/>
      <ellipse class="coat" rx="27" ry="14"/>` + (p
      ? `<circle class="hat" r="14" cy="-3"/><path class="band" d="M-12-3a12 12 0 0 0 24 0"/><circle class="bob" r="5" cy="-3"/>`
      : `<circle class="hat" r="18" cy="-3"/><circle class="band" r="10" cy="-3"/><circle class="crown" r="7" cy="-3"/>`) + '</g>';
  }
  const token = p => `<svg class="token" viewBox="-31 -31 62 62" aria-hidden="true">${walker(p)}</svg>`;
  return { rng, blob, walker, token };
})();
