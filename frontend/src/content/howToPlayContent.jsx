import { SHOW_BADGES } from '../utils/endless';
import { Crown } from 'lucide-react';
/** Paliers des badges du mode infini (mêmes seuils que BADGE_STEPS, core/endless.py ; l'arc-en-ciel reste secret). */
function badgeRules(bronze, silver, gold) {
  if (!SHOW_BADGES) return null;
  return (
    <>
      ∞ Réussis <strong>{bronze}</strong>, <strong>{silver}</strong> puis <strong>{gold} niveaux</strong> dans une partie pour gagner le badge de <strong>bronze</strong>, d'<strong>argent</strong> puis d'<strong>or</strong>.
      <br /><br />
    </>
  );
}

export const HOW_TO_PLAY_CONTENT = {
  general: {
    title: "Comment jouer à Cubdle",
    body: (
      <>
        Cubdle te propose chaque jour <strong>5 défis</strong> autour du monde du speedcubing français.
        <br /><br />
        Devine le <strong>cubeur</strong>, la <strong>compétition</strong>, le <strong>classement</strong>, le <strong>podium</strong> ou la <strong>localisation</strong> du jour à partir d'indices qui se révèlent au fil de tes tentatives.
        <br /><br />
        Tu peux également te connecter avec ton compte WCA pour <strong>sauvegarder ta progression</strong> et <strong>apparaître dans les classements du jour.</strong>
      </>
    ),
  },

  // Maj de décembre : 6 jeux
  general_v2: {
    title: "Comment jouer à Cubdle",
    body: (
      <>
        Cubdle te propose chaque jour <strong>6 défis</strong> autour du monde du speedcubing français : devine le <strong>cubeur</strong>, la <strong>compétition</strong>, le <strong>classement</strong>, le <strong>podium</strong>, le <strong>NR</strong> et la <strong>localisation</strong> du jour. Les défis changent chaque jour à <strong>minuit (heure de Paris)</strong>.
        <br /><br />
        Connecte-toi avec ton compte WCA pour <strong>sauvegarder ta progression</strong> et <strong>apparaître dans les classements</strong>. Chaque jeu te rapporte de <strong>10 à 100 points</strong> selon ta place du jour ; ils s'additionnent sur la <strong>semaine</strong> et le <strong>mois</strong>.
        <br /><br />
        <Crown size={16} strokeWidth={2.5} className="inline -mt-1 text-black fill-cubdle-yellow" aria-hidden="true" /> Le gagnant de la semaine porte la <strong>couronne</strong> toute la semaine suivante.
        <br />
        🔥 Termine les 6 jeux chaque jour pour faire grimper ta <strong>streak</strong>.
        <br /><br />
        Tu as manqué un jour ? Tu peux <strong>rattraper les défis manqués</strong> à partir de 10 jours après leur date, depuis « Anciens défis » (hors classement).
        <br /><br />
        ∞ Envie de jouer encore ? Le <strong>mode infini</strong> enchaîne les cubeurs, les compétitions, les podiums ou les NR à deviner, de plus en plus durs, jusqu'à ce que tu n'aies plus de vies.
      </>
    ),
  },

  infini: {
    title: "Mode infini Cubeur",
    body: (
      <>
        Devine des <strong>cubeurs à la suite</strong>, sans limite : à chaque cubeur trouvé, tu passes au <strong>niveau suivant</strong>, et les cubeurs sont de moins en moins connus. Comme dans le jeu du jour, ils sont tous classés <strong>80e ou mieux</strong> dans au moins une épreuve.
        <br /><br />
        🎲 Ta toute première proposition, le <strong>starter</strong>, est gratuite : elle te sert de point de départ.
        <br /><br />
        ❤️ Tu commences avec <strong>10 vies</strong>. Chaque mauvaise proposition en coûte une, chaque cubeur trouvé t'en rend une (10 au maximum). Plus de vies, partie terminée !
        <br /><br />
        🔁 Le cubeur que tu viens de trouver devient ta <strong>ligne de départ</strong> pour le suivant : ses cases sont comparées au nouveau cubeur à deviner. Elle est gratuite et ne coûte pas de vie.
        <br /><br />
        💡 Après <strong>3 erreurs</strong> sur un même cubeur, la première lettre de son nom est dévoilée, puis une de plus toutes les 3 erreurs.
        <br /><br />
        {badgeRules(30, 50, 100)}
        🪙 Tu as <strong>3 jetons de partie</strong> : lancer une partie en coûte un, et tu en regagnes un <strong>toutes les heures</strong>. Une seule partie à la fois par jeu : en relancer une termine celle en cours.
        <br /><br />
        🏆 Le classement retient ta <strong>meilleure partie</strong> : le niveau le plus haut ; à égalité, le premier à l'avoir atteint. Le mode infini est réservé aux joueurs connectés.
      </>
    ),
  },

  infini_compet: {
    title: "Mode infini Compétition",
    body: (
      <>
        Devine des <strong>compétitions à la suite</strong>, sans limite : à chaque compétition trouvée, tu passes au <strong>niveau suivant</strong>, et les compétitions sont de moins en moins connues : d'abord les plus récentes, les plus grosses et les championnats.
        <br /><br />
        🎲 Ta toute première proposition, le <strong>starter</strong>, est gratuite : elle te sert de point de départ.
        <br /><br />
        ❤️ Tu commences avec <strong>10 vies</strong>. Chaque mauvaise proposition en coûte une, chaque compétition trouvée t'en rend une (10 au maximum). Plus de vies, partie terminée !
        <br /><br />
        🔁 La compétition que tu viens de trouver devient ta <strong>ligne de départ</strong> pour la suivante : ses cases sont comparées à la nouvelle compétition à deviner. Elle est gratuite et ne coûte pas de vie.
        <br /><br />
        💡 Après <strong>3 erreurs</strong> sur une même compétition, la première lettre de son nom est dévoilée, puis une de plus toutes les 3 erreurs.
        <br /><br />
        {badgeRules(30, 50, 100)}
        🪙 Tu as <strong>3 jetons de partie</strong> : lancer une partie en coûte un, et tu en regagnes un <strong>toutes les heures</strong>. Une seule partie à la fois par jeu : en relancer une termine celle en cours.
        <br /><br />
        🏆 Le classement retient ta <strong>meilleure partie</strong> : le niveau le plus haut ; à égalité, le premier à l'avoir atteint. Le mode infini est réservé aux joueurs connectés.
      </>
    ),
  },

  infini_podium: {
    title: "Mode infini Podium",
    body: (
      <>
        Des <strong>podiums de championnats de France à la suite</strong> : trouve toutes les personnes du podium pour passer au niveau suivant.
        <br /><br />
        📅 Les premiers niveaux piochent dans les championnats les <strong>plus récents</strong>, puis de plus en plus anciens s'y ajoutent.
        <br /><br />
        ❤️ Tu commences avec <strong>10 vies</strong>. Chaque personne hors du podium en coûte une, et tu en regagnes une <strong>tous les 5 niveaux</strong> (10 au maximum).
        <br /><br />
        💡 Après <strong>3 erreurs</strong> sur un même podium, la première lettre de chaque nom est dévoilée, puis une de plus toutes les 3 erreurs.
        <br /><br />
        📚 Un podium ne tombe <strong>jamais deux fois</strong> dans une partie.
        <br /><br />
        {badgeRules(30, 50, 100)}
        🪙 Tu as <strong>3 jetons</strong> rien que pour ce jeu, et tu en regagnes un <strong>toutes les heures</strong>. Le classement retient ta <strong>meilleure partie</strong>.
      </>
    ),
  },

  infini_nr: {
    title: "Mode infini NR",
    body: (
      <>
        Des <strong>records de France à la suite</strong> : on te donne l'épreuve, le temps et la date, à toi de trouver <strong>qui</strong> l'a établi.
        <br /><br />
        📅 Les premiers niveaux piochent dans les records les <strong>plus récents</strong>, puis de plus en plus anciens s'y ajoutent.
        <br /><br />
        ❤️ Tu commences avec <strong>5 vies</strong>. Chaque erreur en coûte une, et tu en regagnes une <strong>tous les 5 niveaux</strong> (5 au maximum).
        <br /><br />
        💡 Après <strong>2 erreurs</strong> sur un même record, la première lettre du nom est dévoilée, puis une de plus toutes les 2 erreurs.
        <br /><br />
        📚 Un record ne tombe <strong>jamais deux fois</strong> dans une partie.
        <br /><br />
        {badgeRules(50, 100, 200)}
        🪙 Tu as <strong>3 jetons</strong> rien que pour ce jeu, et tu en regagnes un <strong>toutes les heures</strong>. Le classement retient ta <strong>meilleure partie</strong>.
      </>
    ),
  },

  nr: {
    title: "Devine le NR",
    body: (
      <>
        Chaque jour, un <strong>record de France</strong> (actuel ou ancien) : on te donne l'<strong>épreuve</strong>, le <strong>temps</strong> (ou le score) et la <strong>date</strong> à laquelle il a été établi.
        <br /><br />
        À toi de trouver <strong>qui</strong> l'a réalisé, en tapant un nom dans la barre de recherche. Toutes les personnes ayant détenu au moins un record de France sont proposées.
        <br /><br />
        Toutes les <strong>5 erreurs</strong>, une nouvelle <strong>lettre du nom</strong> est dévoilée.
        <br /><br />
        Si un record a été établi exactement en même temps par plusieurs personnes, chacune d'elles est une bonne réponse.
      </>
    ),
  },

  cubeur: {
    title: "Devine le cubeur",
    body: (
      <>
        Un <strong>cubeur</strong> à trouver chaque jour, choisi parmi les cubeurs classés <strong>80e ou mieux</strong> dans au moins une épreuve de la WCA.
        <br /><br />
        Tape un nom dans la barre de recherche : chaque tentative te donne des indices (genre, année de départ, classements par épreuve...) pour te rapprocher de la bonne réponse.
        <br /><br />
        Pour les <strong>valeurs numériques</strong> (nombre de compétitions, médailles), une <strong>flèche vers le haut</strong> signifie que la valeur recherchée est <strong>supérieure</strong> à la tentative, et inversement pour une flèche vers le bas.
        <br /><br />
        Attention cependant pour les <strong>classements nationaux</strong> par épreuve : comme il s'agit d'un rang, une <strong>flèche vers le haut</strong> indique cette fois un <strong>meilleur classement</strong> que la tentative, donc un nombre plus petit.
        <br /><br />
        Ces classements sont ceux <strong>à la moyenne</strong>, sauf pour les épreuves <strong>à l'aveugle</strong> (3BLD, 4BLD, 5BLD et Multi-Blind), classées <strong>au single</strong>.
        <br /><br />
        Les cubeurs n'ayant pas renseigné leur genre sur la WCA apparaîtront avec un <strong>'X'</strong> dans la case correspondante.
        <br /><br />
        Toutes les <strong>5 erreurs</strong>, une nouvelle <strong>lettre du nom</strong> est dévoilée (via le bouton 💡).
      </>
    ),
  },

  compet: {
    title: "Devine la compétition",
    body: (
      <>
        Une <strong>compétition WCA</strong> à trouver chaque jour, choisie parmi toutes les compétitions ayant eu lieu en France.
        <br /><br />
        Tape un nom dans la barre de recherche : chaque tentative te donne des indices (période, épreuves, organisateurs...) pour te rapprocher de la bonne réponse.
        <br /><br />
        Pour le <strong>nombre de compétiteurs</strong>, une <strong>flèche vers le haut</strong> signifie que la valeur recherchée est <strong>supérieure</strong> à la tentative, et inversement pour une flèche vers le bas.
        <br /><br />
        Pour les épreuves, trois états sont possibles :
        <br />
        - <strong className="text-green-600">Vert</strong> : l'épreuve est <strong>présente</strong> à la fois dans la compétition tentée et dans celle à deviner
        <br />
        - <strong className="text-red-600">Rouge</strong> : l'épreuve est présente dans la compétition tentée, mais <strong>pas dans celle à deviner</strong>
        <br />
        - <strong className="text-gray-400">Gris</strong> : l'épreuve est <strong>absente de la compétition tentée</strong>, aucune information n'est donc affichée à son sujet
        <br /><br />
        Pour les organisateurs et délégués, également une logique de couleurs :
        <br />
        - <strong className="text-green-600">Vert</strong> : les deux équipes sont exactement <strong>identiques</strong>
        <br />
        - <strong className="text-orange-500">Orange</strong> : <strong>certaines personnes sont communes</strong> aux deux équipes
        <br />
        - <strong className="text-red-600">Rouge</strong> : <strong>aucune personne en commun</strong> entre les deux équipes
        <br /><br />
        Il est possible de cliquer sur une de ces cases pour voir la <strong>liste des personnes</strong>.
        <br /><br />
        Toutes les <strong>5 erreurs</strong>, une nouvelle <strong>lettre du nom</strong> est dévoilée (via le bouton 💡).
      </>
    ),
  },

  ranking: {
    title: "Devine le classement",
    body: (
      <>
        But du jeu : trouver le <strong>classement national</strong> d'un cubeur tiré au sort, dans l'épreuve affichée : à la <strong>moyenne</strong>, ou au <strong>single</strong> pour les épreuves à l'aveugle.
        <br /><br />
        Tu n'as qu'<strong>un seul essai</strong> : propose un rang entre 1 et 100.
        <br /><br />
        Ton score est l'<strong>écart</strong> entre ton rang et le vrai rang : 0, c'est parfait, et plus c'est bas, mieux c'est.
        <br /><br />
        Si plusieurs personnes sont classées ex æquo, viser n'importe quel rang entre elles compte comme le bon rang.
      </>
    ),
  },

  // Ancienne règle (jusqu'au 30 novembre 2026)
  ranking_legacy: {
    title: "Devine le classement",
    body: (
      <>
        But du jeu : trouver le <strong>classement</strong> d'un cubeur tiré au sort.
        <br /><br />
        Propose une valeur entre 1 et 100, et révèle au fur et à mesure les noms et temps des personnes du classement pour t'aider à deviner la <strong>position exacte</strong> du cubeur recherché.
        <br /><br />
        Si plusieurs personnes sont classées ex æquo, elles seront toutes affichées d'un coup et comptées comme une <strong>seule tentative</strong>.
      </>
    ),
  },

  podium: {
    title: "Devine le podium",
    body: (
      <>
        But du jeu : trouver les cubeurs sur le <strong>podium</strong> d'une épreuve d'un <strong>Championnat de France</strong> tiré au hasard (en cas d'<strong>ex æquo</strong>, il peut y avoir plus de 3 personnes à trouver).
        <br /><br />
        Propose un à un les cubeurs que tu penses voir sur ce podium. Les finalistes hors podium s'affichent avec leur place.
        <br /><br />
        Les temps affichés sont ceux du <strong>classement de la finale</strong> : la moyenne, ou le single pour les épreuves à l'aveugle et les finales sans moyenne.
        <br /><br />
        Toutes les <strong>5 erreurs</strong>, une nouvelle <strong>lettre du nom</strong> de chaque personne est dévoilée. Ton score est ton nombre d'erreurs.
      </>
    ),
  },

  location: {
    title: "Devine la localisation",
    body: (
      <>
        Clique sur la carte pour deviner <strong>où s'est déroulée</strong> la compétition affichée. Attention, <strong>une seule tentative</strong> est possible.
        <br /><br />
        Ton score (sur <strong>5000</strong>) dépend de ta distance au lieu réel : 5000 si tu tombes pile dessus, environ <strong>2500 à 70 km</strong>, et de moins en moins au-delà.
        <br /><br />
        Une fois ta tentative validée, tu peux afficher celles des <strong>autres joueurs</strong> sur la carte.
      </>
    ),
  },
};
