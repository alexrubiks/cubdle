from datetime import time

from django.db import models

class User(models.Model):
    wca_id = models.CharField(max_length=10, unique=True)
    pseudo = models.CharField(max_length=30)
    # Badge ❤️ « A soutenu Cubdle » : coché à la main dans l'admin
    is_supporter = models.BooleanField(default=False)
    # Créateur de Cubdle : badge mini cube, et seul à pouvoir porter le dégradé royal (cf. core/profiles.py)
    is_creator = models.BooleanField(default=False)
    # Guess de base (Préférences du compte) : proposé en un clic avant le 1er essai
    base_cubeur = models.ForeignKey("Cubeur", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    base_competition = models.ForeignKey("Competition", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    # Date de création du compte (vide pour les comptes créés avant l'ajout du champ)
    created_at = models.DateTimeField(null=True, blank=True)
    # Série 🔥 d'avant la maj de décembre, calculée une fois (compute_streak_history) :
    # série en cours au 30/11 au soir, et meilleure série d'avant le 1er décembre
    streak_carry = models.PositiveIntegerField(default=0)
    streak_best_before = models.PositiveIntegerField(default=0)
    # Badges des modes infinis, gardés à vie : {jeu: palier} (cf. core.endless.award_badge)
    endless_badges = models.JSONField(default=dict, blank=True)
    # Dernier palier dont l'animation a été vue, par jeu (cf. core.endless.badges_to_celebrate)
    celebrated_badges = models.JSONField(default=dict, blank=True)
    # Badges de collection, gardés à vie : {clé: palier} (cf. core/badges.py). Vide : jamais calculés.
    badges = models.JSONField(null=True, blank=True)
    # Dernier palier dont l'animation a été vue, par badge (cf. core.badges.new_badges)
    seen_badges = models.JSONField(default=dict, blank=True)
    # Nouveautés déjà vues (clés : core/news.py)
    seen_announcements = models.JSONField(default=list, blank=True)
    # Personnalisation du profil (cf. core/profiles.py). Vide = choix par défaut.
    avatar = models.JSONField(null=True, blank=True)        # cube : 9 couleurs, ligne par ligne
    banner_color = models.CharField(max_length=20, blank=True, default="")
    banner_pattern = models.CharField(max_length=20, blank=True, default="")
    shown_badges = models.JSONField(null=True, blank=True)  # clés des badges du profil (3 max), le 1er aussi devant le pseudo

    # Compatibilité avec request.user.is_authenticated (DRF / progress.py)
    is_authenticated = True
    is_anonymous = False

    def __str__(self):
        return self.pseudo


class Game(models.Model):
    slug = models.CharField(max_length=20, unique=True)  # "cuber", "compet", etc.
    name = models.CharField(max_length=100)

    def __str__(self):
        return self.name


class Score(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    game = models.ForeignKey(Game, on_delete=models.CASCADE)
    score = models.IntegerField()
    # Date du DÉFI joué (et non date à laquelle on a joué)
    date = models.DateField()
    played_at = models.DateTimeField(auto_now_add=True, null=True)
    # Partie jouée en décalé (archive) : hors classement
    is_late = models.BooleanField(default=False)

    class Meta:
        unique_together = ('user', 'game', 'date')
        indexes = [
            models.Index(fields=['game', 'date']),
        ]

    def __str__(self):
        return f"{self.user} a obtenu un score de {self.score} au jeu {self.game}"


class Event(models.Model):
    slug = models.CharField(max_length=10, unique=True)  # "333", "222", "pyram"
    name = models.CharField(max_length=50)               # "3x3x3", "2x2x2"
    has_avg = models.BooleanField(default=True)          # False pour multiblind

    def __str__(self):
        return self.name


class Cubeur(models.Model):
    wca_id = models.CharField(max_length=10, unique=True)
    is_active = models.BooleanField(default=True)
    first_name = models.CharField(max_length=100)
    last_name = models.CharField(max_length=100)
    gender = models.CharField(max_length=1, default='?', choices=[('m', 'Male'), ('f', 'Female'), ('o', 'Other'), ('?', 'Unknown')])
    wca_year = models.IntegerField()
    competition_count = models.IntegerField(default=0)
    gold_count = models.IntegerField(default=0)
    silver_count = models.IntegerField(default=0)
    bronze_count = models.IntegerField(default=0)
    avatar_url = models.URLField(null=True, blank=True)

    def __str__(self):
        return f"{self.first_name} {self.last_name}"


class CubeurRanking(models.Model):
    cubeur = models.ForeignKey(Cubeur, on_delete=models.CASCADE, related_name='rankings')
    event = models.ForeignKey(Event, on_delete=models.CASCADE)
    result_type = models.CharField(choices=[('single', 'Single'), ('average', 'Average')])
    score = models.IntegerField(default=-1)
    national_rank = models.IntegerField(null=True, blank=True)

    class Meta:
        unique_together = ('cubeur', 'event', 'result_type')
        indexes = [
            models.Index(fields=['cubeur', 'event', 'result_type']),
        ]

    def __str__(self):
        return f"{self.cubeur} est classé {self.national_rank} au {self.event} ({self.result_type})"


class Competition(models.Model):
    wca_id = models.CharField(max_length=100, unique=True)
    name = models.CharField(max_length=200)
    date_from = models.DateField(null=True)
    month = models.CharField(max_length=20)
    year = models.CharField(max_length=20)
    day_count = models.IntegerField()
    participant_count = models.IntegerField(default=-1)
    latitude = models.FloatField()
    longitude = models.FloatField()
    is_championship = models.BooleanField(default=False)
    events = models.ManyToManyField(Event)
    organizers = models.JSONField(default=list)  # ["Nom Prénom", "Nom Prénom"]
    delegates = models.JSONField(default=list)

    def __str__(self):
        return self.name


class ChampionshipResult(models.Model):
    competition = models.ForeignKey(Competition, on_delete=models.CASCADE)
    cubeur = models.ForeignKey(Cubeur, on_delete=models.CASCADE)
    event = models.ForeignKey(Event, on_delete=models.CASCADE)
    position = models.IntegerField()
    best = models.IntegerField(default=-1)
    average = models.IntegerField(default=-1)  # -1 si pas de moyenne

    class Meta:
        unique_together = ('competition', 'cubeur', 'event')
        indexes = [
            models.Index(fields=['competition', 'event']),
        ]

    def __str__(self):
        return f"{self.cubeur} a terminé en {self.position} position au {self.event} à la compétition {self.competition}"


class CubeurNationalityException(models.Model):
    cubeur = models.ForeignKey(Cubeur, on_delete=models.CASCADE)
    country = models.CharField(max_length=2)  # "FR"
    # les valeurs dans year_from et year_until sont incluantes
    year_from = models.IntegerField(null=True, blank=True)  # None = depuis toujours
    year_until = models.IntegerField(null=True, blank=True)  # None = jusqu'à aujourd'hui
    
    class Meta:
        verbose_name = "Exception de nationalité"

    def __str__(self):
        return f"{self.cubeur} a été {self.country} de {self.year_from if self.year_from else 'ses débuts'} à {self.year_until if self.year_until else 'aujourd\'hui'}"
    

class DailyChallenge(models.Model):
    date = models.DateField(primary_key=True)
    
    # Jeu 1 - Devine le cubeur
    cubeur = models.ForeignKey(Cubeur, on_delete=models.SET_NULL, null=True, related_name='daily_cubeur')
    
    # Jeu 2 - Devine la compet
    competition = models.ForeignKey(Competition, on_delete=models.SET_NULL, null=True, related_name='daily_competition')
    
    # Jeu 3 - Devine le classement
    ranking_cubeur = models.ForeignKey(Cubeur, on_delete=models.SET_NULL, null=True, related_name='daily_ranking')
    ranking_event = models.ForeignKey(Event, on_delete=models.SET_NULL, null=True)
    ranking_result_type = models.CharField(max_length=10, default="average")
    # Réponse figée à la génération (le classement national évolue à chaque import)
    ranking_answer_rank = models.IntegerField(null=True, blank=True)
    ranking_answer_score = models.IntegerField(null=True, blank=True)
    # Nb de personnes ex æquo à ce rang (le groupe occupe les places rang..rang+n-1)
    ranking_answer_tie_count = models.IntegerField(null=True, blank=True)

    # Devine le NR (maj de décembre)
    nr_record = models.ForeignKey(
        "NationalRecord", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    
    # Jeu 4 - Devine le podium
    podium_competition = models.ForeignKey(Competition, on_delete=models.SET_NULL, null=True, related_name='daily_podium')
    podium_event = models.ForeignKey(Event, on_delete=models.SET_NULL, null=True, related_name='daily_podium_event')
    
    # Jeu 5 - Devine la localisation
    location_competition = models.ForeignKey(Competition, on_delete=models.SET_NULL, null=True, related_name='daily_location')

    def __str__(self):
        return f"Défis du {self.date}"
    

class DailyProgress(models.Model):
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
    )

    date = models.DateField()

    cubeur_guesses = models.JSONField(default=list)
    compet_guesses = models.JSONField(default=list)
    ranking_guesses = models.JSONField(default=list)
    podium_guesses = models.JSONField(default=list)
    location_guess = models.JSONField(default=dict)
    nr_guesses = models.JSONField(default=list)

    cubeur_latest_hint = models.JSONField(default=None, null=True)
    compet_latest_hint = models.JSONField(default=None, null=True)
    podium_latest_hint = models.JSONField(default=dict)
    nr_latest_hint = models.JSONField(default=None, null=True)

    cubeur_done = models.BooleanField(default=False)
    compet_done = models.BooleanField(default=False)
    ranking_done = models.BooleanField(default=False)
    podium_done = models.BooleanField(default=False)
    location_done = models.BooleanField(default=False)
    nr_done = models.BooleanField(default=False)

    # « Passer à l'indice » : {jeu: [{at, n, to}, ...]} (erreurs ajoutées volontairement)
    skips = models.JSONField(default=dict, blank=True)

    class Meta:
        unique_together = ('user', 'date')
        indexes = [
            models.Index(fields=['user', 'date']),
        ]

class NationalRecord(models.Model):
    """
    Record de France (NR, ou ER/WR établi par un·e Français·e), actuel ou historique.
    Importé depuis l'export officiel WCA (commande import_nr_history), jamais modifié
    ni supprimé par l'import : les corrections manuelles faites dans l'admin sont conservées.
    """
    RECORD_TYPES = [("single", "Single"), ("average", "Average")]

    wca_id = models.CharField(max_length=10, db_index=True)
    name = models.CharField(max_length=100)
    # Épreuve en texte (et non FK vers Event) pour inclure les épreuves disparues
    event_id = models.CharField(max_length=10)
    event_name = models.CharField(max_length=60)
    record_type = models.CharField(max_length=10, choices=RECORD_TYPES)
    # Valeur brute WCA (centisecondes, nb de coups ×100 pour la moyenne FMC, encodage MBLD…)
    value = models.IntegerField()
    # Marquage d'origine dans l'export : NR, ER ou WR
    record_tag = models.CharField(max_length=3, default="NR")
    competition_id = models.CharField(max_length=64)
    competition_name = models.CharField(max_length=200)
    date = models.DateField()

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["wca_id", "event_id", "record_type", "value", "competition_id"],
                name="unique_national_record",
            )
        ]
        indexes = [models.Index(fields=["event_id", "record_type"])]
        ordering = ["event_id", "record_type", "date"]

    def __str__(self):
        return f"{self.event_id} {self.record_type} {self.value} — {self.name} ({self.date})"

    @property
    def is_current(self):
        """NR encore en vigueur (meilleure valeur de l'épreuve, ex æquo compris)."""
        best = (
            NationalRecord.objects
            .filter(event_id=self.event_id, record_type=self.record_type)
            .aggregate(models.Min("value"))["value__min"]
        )
        return self.value == best


################################################################################
#####  MODE ILLIMITÉ (nom de code : endless)  ##################################
################################################################################

class EndlessPlayer(models.Model):
    """Jetons de partie du mode illimité, par jeu (recalculés à la volée, cf. core/endless.py)."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="endless")
    game = models.CharField(max_length=10, default="cubeur")  # clé de core.endless.RULES
    tokens = models.PositiveSmallIntegerField(default=3)
    # Point de départ de la recharge en cours (ignoré quand les jetons sont au max)
    tokens_refreshed_at = models.DateTimeField()

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "game"], name="unique_endless_player_game")]

    def __str__(self):
        return f"{self.user} ({self.game}) : {self.tokens} jeton(s)"


class BaseRun(models.Model):
    """
    Une partie du mode infini, seul (EndlessRun) ou en équipe (TeamRun) : une suite de réponses à
    deviner (cubeurs, NR…). C'est tout ce que lisent et modifient les moteurs core/endless_*.py.
    Cubeur et Compét : la réponse trouvée devient la « ligne de départ » du niveau suivant.
    NR et Podium : pas de starter ni de départ.
    targets et guesses contiennent des identifiants propres au jeu (cf. core/endless_*.py).
    """
    STATUS_ACTIVE = "active"
    STATUS_LOST = "lost"
    STATUS_ABANDONED = "abandoned"
    STATUS_COMPLETED = "completed"  # plus rien à deviner : mode terminé
    STATUS_CHOICES = [
        (STATUS_ACTIVE, "En cours"),
        (STATUS_LOST, "Perdue"),
        (STATUS_ABANDONED, "Abandonnée"),
        (STATUS_COMPLETED, "Terminée"),
    ]

    game = models.CharField(max_length=10, default="cubeur")  # clé de core.endless.RULES
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_ACTIVE)

    lives = models.PositiveSmallIntegerField()
    found_count = models.PositiveIntegerField(default=0)   # = score de la partie
    errors_total = models.PositiveIntegerField(default=0)
    # Moment où le niveau actuel a été atteint (dernier cubeur trouvé) : départage du classement
    level_reached_at = models.DateTimeField(null=True, blank=True)

    starter = models.ForeignKey(Cubeur, on_delete=models.PROTECT, null=True, blank=True, related_name="+")
    # Compét : son starter (la réponse et le départ se déduisent de targets)
    starter_competition = models.ForeignKey(Competition, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    guesses = models.JSONField(default=list)   # ids des mauvaises propositions du niveau en cours
    targets = models.JSONField(default=list)   # ids de tous les cubeurs tirés, dans l'ordre (dernier = en cours)
    # Niveaux terminés : [{level, target: {id, name}, attempts, rows: [{id, name, kind, comparison}]}]
    # (cases déjà calculées pour réafficher la partie sans tout recalculer)
    history = models.JSONField(default=list)

    started_at = models.DateTimeField(auto_now_add=True)
    ended_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        abstract = True

    @property
    def level(self):
        """Niveau en cours ou atteint ; dernier niveau réussi si le jeu est terminé."""
        return self.found_count + (self.status != self.STATUS_COMPLETED)

    @property
    def awaiting_starter(self):
        """Partie qui attend son starter : la toute 1re proposition, gratuite."""
        return self.game in ("cubeur", "compet") and self.status == self.STATUS_ACTIVE and not self.targets


class EndlessRun(BaseRun):
    """Une partie du mode infini d'un joueur."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="endless_runs")
    # Cubeur à deviner et ligne de départ, gardés pour l'admin Django (se déduisent de targets)
    target = models.ForeignKey(Cubeur, on_delete=models.PROTECT, null=True, blank=True, related_name="+")
    base = models.ForeignKey(Cubeur, on_delete=models.PROTECT, null=True, blank=True, related_name="+")

    class Meta:
        indexes = [models.Index(fields=["user", "game", "status"])]

    def __str__(self):
        return f"{self.user} — {self.found_count} trouvé(s) ({self.status})"


################################################################################
#####  MODE INFINI DES COMPÉTITIONS  ###########################################
################################################################################

class CompChallenge(models.Model):
    """
    Mode infini d'une compétition, pour ses inscrits et pendant ses horaires (cf. core/comp_game.py).
    Rempli tout seul par core/comp_import.py. Les inscrits restent ici : aucun autre jeu ne les voit.
    """
    wca_id = models.CharField(max_length=100, unique=True)
    name = models.CharField(max_length=200)
    city = models.CharField(max_length=100)
    timezone = models.CharField(max_length=50, default="Europe/Paris")
    # Horaires, un par jour : [[début, fin], …] (ISO 8601). Entre deux jours, le jeu est en pause.
    windows = models.JSONField(default=list)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    # Inscrits du plus connu au moins connu (format : core/comp_import.py), figés à l'ouverture
    roster = models.JSONField(default=list)
    synced_at = models.DateTimeField()

    class Meta:
        ordering = ["starts_at", "name"]

    def __str__(self):
        return self.name

    @property
    def year(self):
        return self.starts_at.year


class CompRun(models.Model):
    """La partie d'un inscrit : une seule par compétition, créée à sa première proposition."""
    game = "cubeur"  # mêmes règles que le mode infini Cubeur (core.endless.RULES)

    challenge = models.ForeignKey(CompChallenge, on_delete=models.CASCADE, related_name="runs")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="comp_runs")
    status = models.CharField(max_length=10, choices=BaseRun.STATUS_CHOICES, default=BaseRun.STATUS_ACTIVE)
    lives = models.PositiveSmallIntegerField()
    found_count = models.PositiveIntegerField(default=0)
    errors_total = models.PositiveIntegerField(default=0)
    level_reached_at = models.DateTimeField(null=True, blank=True)
    guesses = models.JSONField(default=list)  # IDs WCA des mauvaises propositions du niveau
    history = models.JSONField(default=list)  # niveaux terminés, comme BaseRun.history
    started_at = models.DateTimeField(auto_now_add=True)
    ended_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["challenge", "user"], name="unique_comp_run")]

    def __str__(self):
        return f"{self.user} à {self.challenge} : {self.found_count} trouvé(s)"


class PushSubscription(models.Model):
    """Un appareil (navigateur) abonné aux notifications d'un joueur."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="push_subscriptions")
    endpoint = models.CharField(max_length=1000, unique=True)  # adresse fournie par le navigateur
    p256dh = models.CharField(max_length=200)                  # clés de chiffrement du navigateur
    auth = models.CharField(max_length=100)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Appareil de {self.user}"


class NotificationSettings(models.Model):
    """Réglages des notifications d'un joueur, communs à ses appareils (heures de Paris)."""
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="notification_settings")
    # Rappel du jour : s'il reste des jeux à faire
    daily_enabled = models.BooleanField(default=True)
    daily_time = models.TimeField(default=time(12, 0))
    # Série en danger : si la série n'est pas encore validée
    streak_enabled = models.BooleanField(default=True)
    streak_time = models.TimeField(default=time(21, 0))
    # Dernier jour (Paris) où chaque notification est partie : une fois par jour au plus
    daily_sent_on = models.DateField(null=True, blank=True)
    streak_sent_on = models.DateField(null=True, blank=True)

    class Meta:
        verbose_name_plural = "notification settings"

    def __str__(self):
        return f"Notifications de {self.user}"


################################################################################
#####  JEU EN LIGNE  ###########################################################
################################################################################

class OnlineRoom(models.Model):
    """
    Un salon du jeu en ligne : on y entre à plusieurs avec le même code (cf. core/online.py).
    `version` augmente à chaque changement : les navigateurs qui ont déjà cette version ne reçoivent rien.
    """
    MODE_COOP = "coop"
    MODE_VERSUS = "versus"
    MODES = [(MODE_COOP, "Coopération"), (MODE_VERSUS, "Versus")]

    code = models.CharField(max_length=8, unique=True)
    mode = models.CharField(max_length=6, choices=MODES)
    settings = models.JSONField(default=dict)
    host = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name="+")
    version = models.PositiveIntegerField(default=1)
    playing = models.BooleanField(default=False)  # une partie est en cours
    on_result = models.BooleanField(default=False)  # écran de fin affiché, jusqu'à la partie suivante ou au retour au salon
    versus = models.JSONField(null=True, blank=True)  # partie de Versus, en cours ou dernière (cf. core/online_versus.py)
    # Tout le monde est prêt : la partie démarre à ce moment-là
    starts_at = models.DateTimeField(null=True, blank=True)
    # Joueurs virés : ils ne rentrent pas tout seuls, mais peuvent retaper le code
    kicked = models.JSONField(default=list)
    created_at = models.DateTimeField(auto_now_add=True)
    active_at = models.DateTimeField()  # dernière action dans le salon

    def __str__(self):
        return f"{self.code} ({self.get_mode_display()})"


class OnlineMember(models.Model):
    """Un joueur dans un salon. Un joueur n'est que dans un salon à la fois, sur un ou plusieurs appareils."""
    room = models.ForeignKey(OnlineRoom, on_delete=models.CASCADE, related_name="members")
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="online_member")
    joined_at = models.DateTimeField()
    last_seen = models.DateTimeField()
    ready = models.BooleanField(default=False)
    starters = models.JSONField(default=dict)  # Versus : {"cubeur": id, "compet": id}
    wins = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["joined_at", "id"]

    def __str__(self):
        return f"{self.user} dans {self.room}"


class OnlineTeam(models.Model):
    """Une équipe de Coopération = une combinaison exacte de joueurs. Son nom est facultatif, et unique."""
    key = models.CharField(max_length=120, unique=True)  # ids des joueurs dans l'ordre : « 3-17-42 »
    members = models.ManyToManyField(User, related_name="online_teams")
    name = models.CharField(max_length=24, blank=True)
    # Nom sans majuscules, accents, espaces ni ponctuation : deux équipes ne peuvent pas avoir le même
    name_key = models.CharField(max_length=60, unique=True, null=True, blank=True)

    def __str__(self):
        return self.name or f"Équipe {self.key}"


class TeamRun(BaseRun):
    """Une partie de Coopération (cf. core/online_coop.py)."""
    room = models.ForeignKey(OnlineRoom, on_delete=models.SET_NULL, null=True, related_name="team_runs")
    # Ceux qui ont proposé ou voté au moins une fois. Vide tant qu'un seul joueur a participé.
    team = models.ForeignKey(OnlineTeam, on_delete=models.SET_NULL, null=True, blank=True, related_name="runs")
    actors = models.JSONField(default=list)
    proposals = models.JSONField(default=list)  # en cours de vote : [{id, by, key, name, yes, no}]
    event = models.JSONField(null=True, blank=True)  # dernière proposition tranchée, pour l'animation
    seq = models.PositiveIntegerField(default=0)     # numéro de la dernière proposition ou du dernier événement
    stats = models.JSONField(default=dict)           # {id du joueur: compteurs}, pour les rôles de fin

    class Meta:
        indexes = [models.Index(fields=["game", "found_count"])]

    def __str__(self):
        return f"{self.team or 'Équipe'} — {self.found_count} trouvé(s) ({self.status})"
