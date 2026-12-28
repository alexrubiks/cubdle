import { colorOf } from '../../utils/profile';

/* Dessins de la bande animée du Versus (cf. VersusStage). `z` : taille du cube ; `t` : temps en ms. */

export const DECORS = {
  space: { background: '#0c1140', layers: ['#3b3f8f', '#6b4bb8', '#c86bb0'] },
  cubdle: { background: '#0088f7', layers: ['#0074ec', '#0062ff', '#2ba0ff'] },
};

const ICONS = ['333', '222', '444', 'pyram', 'skewb', 'minx', 'sq1', 'clock', 'fto', '333oh'];
const FIRE = ['#fff3b0', '#F2D24D', '#F2D24D', '#FA9C59', '#FA9C59', '#F0455A', '#F0455A'];
const SMOKE = ['#999', '#777', '#555'];

// Icônes d'épreuves teintées, chargées une seule fois : { 'épreuve+couleur': Image }
const tinted = new Map();
function icon(event, color) {
  const key = event + color;
  if (!tinted.has(key)) {
    const image = new Image();
    tinted.set(key, image);
    fetch(`/events-icons/${event}.svg`)
      .then((r) => r.text())
      .then((svg) => {
        const source = svg
          .replace(/<svg([^>]*)>/, (_, attrs) => `<svg${attrs.replace(/\s(width|height|fill)="[^"]*"/g, '')} width="120" height="120" fill="${color}">`);
        image.src = `data:image/svg+xml,${encodeURIComponent(source)}`;
      })
      .catch(() => { /* le décor se passe de cette icône */ });
  }
  return tinted.get(key);
}

/** Objets du décor, semés une fois. Trois profondeurs : loin = petit et lent. */
export function makeSky() {
  return Array.from({ length: 34 }, (_, i) => ({
    x: Math.random(), y: Math.random(), depth: i % 3, event: ICONS[i % ICONS.length], isIcon: i % 5 < 2, size: 0.8 + Math.random() * 0.5,
  }));
}

export function drawSky(c, sky, decor, W, H, offset) {
  const { background, layers } = DECORS[decor] ?? DECORS.space;
  const space = decor !== 'cubdle';
  c.fillStyle = background;
  c.fillRect(0, 0, W, H);
  sky.forEach((o) => {
    const size = (o.isIcon ? 20 : 9) * [0.55, 1, 1.9][o.depth] * o.size;
    const width = W + 120;
    const x = W + 60 - ((offset * [0.35, 0.9, 1.9][o.depth] + o.x * width) % width);
    const y = o.y * (H - size);
    c.globalAlpha = o.depth === 2 && (o.isIcon || !space) ? 0.75 : 0.9;
    if (o.isIcon) {
      const image = icon(o.event, layers[o.depth]);
      if (image.complete && image.naturalWidth) c.drawImage(image, x, y, size, size);
    } else {
      const side = space ? 1 + o.depth : size;
      c.fillStyle = space ? '#fff' : layers[o.depth];
      c.fillRect(x, y, side, side);
    }
  });
  c.globalAlpha = 1;
}

export function drawCube(c, cube, x, y, z, { rotation = 0, alpha = 1 } = {}) {
  c.save();
  c.translate(x, y);
  c.rotate(rotation);
  c.globalAlpha = alpha;
  c.fillStyle = '#000';
  c.beginPath();
  c.roundRect(-z / 2, -z / 2, z, z, z * 0.17);
  c.fill();
  const side = (z * 0.93) / 3;
  cube.forEach((key, i) => {
    c.fillStyle = colorOf(key).hex;
    c.beginPath();
    c.roundRect(-z * 0.465 + (i % 3) * side + side * 0.09, -z * 0.465 + Math.floor(i / 3) * side + side * 0.09, side * 0.82, side * 0.82, side * 0.16);
    c.fill();
  });
  c.restore();
}

/** Traînée de carrés derrière un cube. `power` : 0 à 1,6 ; `smoke` : fumée grise au lieu du feu. */
export function drawFlame(c, x, y, z, t, power, seed, smoke = false) {
  const count = Math.round(6 + power * 8);
  const colors = smoke ? SMOKE : FIRE;
  for (let k = count; k >= 0; k -= 1) {
    const u = k / count;
    const side = z * (0.52 * (1 - u) + 0.08);
    const dx = z * 0.5 + k * z * 0.3 + ((t * 0.06 + k * 37) % (z * 0.3));
    const dy = Math.sin(t * 0.02 + k * 1.7 + seed) * z * 0.13 * u;
    c.globalAlpha = 1 - u * 0.6;
    c.fillStyle = colors[Math.min(colors.length - 1, Math.floor(u * colors.length))];
    c.fillRect(x - dx - side / 2, y + dy - side / 2, side, side);
  }
  c.globalAlpha = 1;
}

/** Le cube s'est écrasé en bas à gauche : ses 9 cases s'éparpillent. `u` : 0 à 1. */
export function drawCrash(c, cube, H, z, u) {
  cube.forEach((key, i) => {
    const angle = -Math.PI * (i / 8) * 0.55 - 0.05;
    const distance = u * (30 + (i % 3) * 22);
    c.globalAlpha = 1 - u;
    c.fillStyle = colorOf(key).hex;
    c.fillRect(14 + Math.cos(angle) * distance, H - 14 + Math.sin(angle) * distance + u * u * 20, z * 0.28, z * 0.28);
  });
  c.globalAlpha = 1;
}

/** Nom du jeu, affiché une seconde au début de la manche. `u` : secondes écoulées. */
export function drawTitle(c, text, W, H, u) {
  if (u < 0 || u > 1) return;
  c.save();
  c.globalAlpha = Math.min(1, (1 - u) * 2);
  c.font = `700 ${40 + u * 14}px Arimo, Arial`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineWidth = 8;
  c.lineJoin = 'round';
  c.strokeStyle = '#000';
  c.fillStyle = '#fff';
  c.strokeText(text, W / 2, H / 2);
  c.fillText(text, W / 2, H / 2);
  c.restore();
}
