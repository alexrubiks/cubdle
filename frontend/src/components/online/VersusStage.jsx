import { useEffect, useRef } from 'react';
import { usePreference } from '../../utils/preferences';
import { endlessGame } from '../../utils/endless';
import { placeLabel, shortNames } from '../../utils/online';
import { drawCrash, drawCube, drawFlame, drawSky, drawTitle, makeSky } from './stageDrawing';

const FONT = '"Plus Jakarta Sans", sans-serif';
const BIG = 700;        // largeur (px) à partir de laquelle on affiche les noms complets
const CRASH_MS = 1500;
const HIT_MS = 420;

/** Vitesse du décor à la manche N : elle monte à chaque manche, jusqu'au double de la première. */
const paceOf = (round) => Math.min(4, 2 + 0.2 * (round - 1));

/** Se rapproche de `target` à la même vitesse quel que soit le nombre d'images par seconde. */
const ease = (value, target, ms, dt) => target + (value - target) * Math.exp(-dt / ms);

/** Marge en haut et en bas : presque rien quand la bande est réduite. */
const marginOf = (H) => (H < 120 ? 3 : 8);
/** Nom à la taille de son couloir. */
const fontSize = (size, lane) => Math.max(8, Math.min(size, lane * 0.88));

/** Notre cube est au milieu de la bande. */
function lanes(players, me) {
  const others = players.filter((p) => p.user_id !== me);
  if (others.length === players.length) return others.map((p) => p.user_id);
  const half = Math.floor(others.length / 2);
  return [...others.slice(0, half).map((p) => p.user_id), me, ...others.slice(half).map((p) => p.user_id)];
}

/**
 * Battle Royale : tout le monde vole vers la droite, on reste au centre. Les autres sont devant ou derrière
 * selon leurs vies. Au fil des éliminations, la caméra se resserre : le couloir d'un éliminé se referme,
 * et ceux des survivants (cubes et noms compris) grandissent.
 */
function drawBattle(c, s, { W, H, t, dt, still }) {
  const { game, me, order, anim, short, scene } = s;
  const byId = Object.fromEntries(game.players.map((p) => [p.user_id, p]));
  const mine = byId[me];
  const out = !mine || mine.out !== null;
  const maxLives = game.settings.lives;
  const margin = marginOf(H);
  const big = W > BIG;
  // open : 1 = couloir ouvert, 0 = refermé, une fois le cube écrasé
  order.forEach((id) => {
    const a = anim[id];
    const crashed = byId[id].out !== null && a.crashAt !== undefined && t - a.crashAt > CRASH_MS;
    a.open = ease(a.open ?? 1, crashed ? 0 : 1, 500, dt);
  });
  const lanesLeft = Math.max(1, order.reduce((sum, id) => sum + anim[id].open, 0));
  const lane = (H - 2 * margin) / lanesLeft;
  const zoom = 1 + 0.5 * (1 - lanesLeft / order.length);

  scene.speed = ease(scene.speed, (out ? 0.8 : mine.found ? 2.2 : 1.25) * paceOf(s.shownRound), 300, dt);
  if (!still) scene.offset += dt * scene.speed * 0.12;
  drawSky(c, scene.sky, s.decor, W, H, scene.offset);

  const best = Math.max(1, ...game.players.filter((p) => p.out === null).map((p) => p.lives));
  scene.center = ease(scene.center ?? maxLives, out ? best : mine.lives, 650, dt);
  // Plus les survivants ont des vies proches, plus leurs écarts se voient
  const alive = game.players.filter((p) => p.out === null).map((p) => p.lives);
  const behind = Math.max(1, scene.center - Math.min(...alive, scene.center));
  const ahead = Math.max(1, Math.max(...alive, scene.center) - scene.center);
  const target = Math.min((big ? 90 : 36) * zoom, (W / 2 - 34) / behind, (W / 2 - (big ? 170 : 80)) / ahead);
  scene.step = ease(scene.step ?? target, target, 500, dt);
  const { step } = scene;

  let top = margin;
  order.forEach((id) => {
    const p = byId[id];
    const a = anim[id];
    const isMe = id === me;
    const z = isMe ? Math.min((big ? 46 : 34) * zoom, lane * 1.35) : Math.min((big ? 34 : 24) * zoom, lane * 0.98);
    const locked = p.blockedUntil > t && !p.found;
    a.lives = ease(a.lives ?? maxLives, p.lives, 260, dt);
    a.lag = ease(a.lag ?? 0, locked ? 1 : 0, 220, dt);
    let y = top + lane * a.open * 0.5;
    top += lane * a.open;
    let x = W / 2 + (a.lives - scene.center - a.lag * 0.55) * step;
    if (!still) {
      x += Math.sin(t * 0.0022 + id * 2.1) * 2.5;
      y += Math.sin(t * 0.003 + id * 1.3) * 1.6;
    }

    if (p.out !== null) {
      a.crashAt ??= t;
      a.crashX ??= x;
      a.crashY ??= y;
      const u = (t - a.crashAt) / CRASH_MS;
      if (u < 1) {
        const fall = u * u;
        const fx = a.crashX + (14 - a.crashX) * fall;
        const fy = a.crashY + (H - 14 - a.crashY) * fall;
        drawFlame(c, fx, fy, z, t, 0.25 * (1 - u), id, true);
        drawCube(c, p.avatar, fx, fy, z, { rotation: -u * 7 });
      } else if (u < 1.5) drawCrash(c, p.avatar, H, z, (u - 1) * 2);
      return;
    }

    const hit = (t - a.hitAt) / HIT_MS;
    let shake = 0;
    if (hit < 1) {
      shake = Math.sin(hit * 28) * 4 * (1 - hit);
      x -= Math.sin(hit * Math.PI) * (isMe ? 18 : 8);
    }
    const winning = game.winner === id;
    if (winning) x += ((t - scene.overAt) / 1000) ** 2 * W * 0.22;
    let power = 0.45;
    if (winning) power = 1.6;
    else if (p.found) power = 1;
    else if (locked) power = 0.1;
    else if (p.lives < 2) power = 0.12 + 0.12 * Math.sin(t * 0.03);
    drawFlame(c, x, y, z, t, power, id, locked);
    drawCube(c, p.avatar, x, y + shake, z);
    if (hit < 0.6) {
      c.globalAlpha = 0.55;
      c.fillStyle = '#F0455A';
      c.beginPath();
      c.roundRect(x - z / 2, y - z / 2, z, z, 4);
      c.fill();
      c.globalAlpha = 1;
    }
    c.font = `700 ${fontSize((big ? 14 : lanesLeft > 6 ? 10 : 12) * zoom, isMe ? 99 : lane)}px ${FONT}`;
    c.textBaseline = 'middle';
    c.lineWidth = lane < 12 ? 2 : 3;
    c.strokeStyle = '#000a';
    c.fillStyle = p.found ? '#b8ff9c' : '#fff';
    const label = `${p.found ? '✓ ' : ''}${big ? p.pseudo : short[id]}`;
    c.strokeText(label, x + z / 2 + 5, y);
    c.fillText(label, x + z / 2 + 5, y);
  });
}

/** Course : piste fixe, un cran par manche gagnée. */
function drawRace(c, s, { W, H, t, dt }) {
  const { game, me, order, anim, short } = s;
  const byId = Object.fromEntries(game.players.map((p) => [p.user_id, p]));
  const { target } = game.settings;
  const big = W > BIG;
  const top = marginOf(H);
  const inner = H - 2 * top;
  const lane = inner / order.length;
  const nameWidth = big ? 170 : Math.min(76, W * 0.2);
  const x0 = nameWidth + 8;
  const x1 = W - 34;
  const first = x0 + lane * 0.5 + 4;
  const step = (x1 + 13 - first) / target;

  c.fillStyle = '#0088f7';
  c.fillRect(0, 0, W, H);
  order.forEach((id, i) => {
    c.fillStyle = i % 2 ? '#0078e6' : '#006fdb';
    c.fillRect(0, top + i * lane, W, lane);
    if (id === me) {
      c.fillStyle = '#ffffff2e';
      c.fillRect(0, top + i * lane, W, lane);
    }
  });
  c.fillStyle = '#fff';
  c.fillRect(x0 - 2, top, 4, inner);
  c.globalAlpha = 0.35;
  for (let k = 1; k < target; k += 1) {
    for (let y = top; y < H - top; y += 10) c.fillRect(first + k * step - 1, y, 2, 5);
  }
  c.globalAlpha = 1;
  const square = inner / Math.round(inner / 8.5);
  for (let col = 0; col < 3; col += 1) {
    for (let row = 0; row * square < inner - 0.5; row += 1) {
      c.fillStyle = (col + row) % 2 ? '#000' : '#fff';
      c.fillRect(x1 + col * square, top + row * square, square + 0.4, square + 0.4);
    }
  }

  order.forEach((id, i) => {
    const p = byId[id];
    const a = anim[id];
    const y = top + (i + 0.5) * lane;
    const z = Math.min(34, lane * 0.86);
    a.wins = ease(a.wins ?? p.wins, p.wins, 240, dt);
    const x = first + a.wins * step;
    const hit = (t - a.hitAt) / HIT_MS;
    const shake = hit < 1 ? Math.sin((t - a.hitAt) * 0.07) * 3 * (1 - hit) : 0;
    c.font = `700 ${fontSize(big ? 14 : order.length > 6 ? 10.5 : 12.5, lane)}px ${FONT}`;
    c.textBaseline = 'middle';
    c.fillStyle = '#fff';
    c.globalAlpha = p.left ? 0.4 : 1;
    let name = big ? p.pseudo : short[id];
    while (c.measureText(name).width > nameWidth - 6 && name.length > 2) name = name.slice(0, -1);
    c.fillText(name, 8, y);
    c.globalAlpha = 1;
    const locked = p.blockedUntil > t;
    if (p.wins - a.wins > 0.03) drawFlame(c, x, y, z, t, 1, id);
    if (locked) drawFlame(c, x, y, z, t, 0.1, id, true);
    drawCube(c, p.avatar, x + shake, y, z, { alpha: p.left ? 0.3 : locked ? 0.6 : 1 });
    // Plusieurs arrivées : la place de chacun, à gauche de son cube
    if (p.place && game.settings.finishers > 1) {
      c.textAlign = 'right';
      c.lineWidth = 3;
      c.strokeStyle = '#000a';
      c.fillStyle = '#F2D24D';
      c.strokeText(placeLabel(p.place), x - z / 2 - 6, y);
      c.fillText(placeLabel(p.place), x - z / 2 - 6, y);
      c.textAlign = 'left';
    }
  });
}

/**
 * Bande animée en haut du Versus. `mini` : plus basse pendant la saisie sur téléphone, avec toujours tous les joueurs.
 * `shownRound` : manche affichée (en retard sur `game` pendant le débrief), son titre s'affiche quand le jeu change.
 * `answerMs` : durée de la réponse affichée par-dessus (0 : aucune), le titre vient après.
 * `game` : dernier état reçu ; tout le reste (positions, secousses, crash) est calculé image par image.
 */
export default function VersusStage({ game, shownRound, me, mini, answerMs, children }) {
  const canvas = useRef(null);
  const [decor] = usePreference('versusDecor');
  const battle = game.settings.type === 'battle';
  const scene = useRef(null);

  // Nouvel état : on note quand chacun s'est trompé, et le début de la manche
  useEffect(() => {
    const now = performance.now();
    const before = scene.current;
    const anim = before?.anim ?? {};
    game.players.forEach((p) => {
      const a = anim[p.user_id] ??= { hitAt: -1e9 };
      const old = before?.game.players.find((q) => q.user_id === p.user_id);
      if (!old && p.out !== null) Object.assign(a, { crashAt: -1e9, open: 0 }); // page rechargée : déjà éliminé
      if (old && (p.lives < old.lives || (p.errors > old.errors && game.round === before.game.round))) a.hitAt = now;
    });
    const newEvent = before && game.event?.id !== before.game.event?.id;
    const answerUntil = newEvent ? now + answerMs : before?.answerUntil ?? 0;
    // Nom du jeu annoncé au début de la manche, seulement s'il change
    const label = game.game && shownRound !== before?.shownRound ? endlessGame(game.game).label : before?.title;
    const newTitle = label !== before?.title;
    scene.current = {
      game, shownRound, me, decor, anim, answerUntil,
      order: before?.order ?? lanes(game.players, me),
      short: shortNames(game.players),
      title: label,
      titleAt: newTitle ? Math.max(now, answerUntil) : before?.titleAt ?? now,
      scene: before?.scene ?? { sky: makeSky(), speed: 1, offset: 0, center: null, overAt: 0 },
    };
    if (game.winner && !scene.current.scene.overAt) scene.current.scene.overAt = now;
  }, [game, shownRound, me, decor, answerMs]);

  useEffect(() => {
    const el = canvas.current;
    const c = el.getContext('2d');
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let previous = performance.now();
    let frame;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const s = scene.current;
      const t = performance.now();
      const dt = Math.min(50, t - previous);
      previous = t;
      const W = el.clientWidth;
      const H = el.clientHeight;
      if (!s || !W || !H) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      if (el.width !== Math.round(W * ratio) || el.height !== Math.round(H * ratio)) {
        el.width = Math.round(W * ratio);
        el.height = Math.round(H * ratio);
      }
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.lineJoin = 'round';
      (s.game.settings.type === 'battle' ? drawBattle : drawRace)(c, s, { W, H, t, dt, still });
      drawTitle(c, s.title ?? '', W, H, (t - s.titleAt) / 1000);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div className={`versus-stage sticky top-0 z-40 w-full border-b-4 border-black ${game.players.length > 5 ? 'versus-stage-tall' : ''} ${mini ? 'versus-stage-mini' : ''}`}>
      <canvas
        ref={canvas}
        role="img"
        aria-label={battle ? 'Position des joueurs selon leurs vies' : "Avancée de chaque joueur vers l'arrivée"}
        className="block h-full w-full"
      />
      {children}
    </div>
  );
}
