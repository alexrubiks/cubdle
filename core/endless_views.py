"""
Mode illimité (nom de code : endless) — API. Réservé aux joueurs connectés,
disponible à partir du lancement de la maj de décembre.

Jeux : cubeur (par défaut), compet, podium et nr, choisis par `game` (dans l'URL en GET, dans le corps en POST).
Chaque jeu a ses jetons, sa partie en cours, son record et son classement.

GET  endless/              état : jetons, record perso, partie en cours
POST endless/start/        dépense un jeton et lance une partie (termine celle en cours)
POST endless/guess/        {cubeur_id}, {competition_id} ou {wca_id} selon le jeu
POST endless/badge-seen/   {tier} animation de badge vue
GET  endless/leaderboard/  meilleure partie de chaque joueur
"""
from functools import wraps

from django.db import transaction
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from core import endless, endless_grid, endless_nr, endless_podium
from core.admin_api import has_early_access
from core.dates import is_launched
from core.models import EndlessRun
from core.profiles import player_card

# Chaque module fournit : start(run), repair(run), guess(run, data) et serialize(run)
ENGINES = {
    "cubeur": endless_grid,
    "compet": endless_grid,
    "podium": endless_podium,
    "nr": endless_nr,
}


def endless_endpoint(view):
    @wraps(view)
    def wrapper(request, *args, **kwargs):
        # Avant le lancement : seulement les admins et les bêta-testeurs (accès anticipé)
        if not is_launched() and not has_early_access(request.user):
            return Response({"error": "Bientôt disponible."}, status=404)
        if not getattr(request.user, "is_authenticated", False):
            return Response({"error": "Connecte-toi avec ton compte WCA pour jouer."}, status=401)
        params = request.query_params if request.method == "GET" else request.data
        game = params.get("game", endless.DEFAULT_GAME)
        if game not in endless.RULES:
            return Response({"error": "Ce jeu n'a pas de mode infini."}, status=404)
        return view(request, game, *args, **kwargs)
    return wrapper


################################################################################
#####  SÉRIALISATION  ##########################################################
################################################################################

def serialize_run(run):
    return {
        "id": run.id,
        "game": run.game,
        "status": run.status,
        "level": run.level,
        "lives": run.lives,
        "max_lives": endless.RULES[run.game].max_lives,
        "found_count": run.found_count,
        "errors_total": run.errors_total,
        "history": run.history,
        "ended_at": run.ended_at,
        "awaiting_starter": run.awaiting_starter,
        **ENGINES[run.game].serialize(run),
    }


def _reached_at(run):
    """Moment où la partie a atteint son niveau (anciennes parties : fin, sinon début)."""
    return run.level_reached_at or run.ended_at or run.started_at


def _best_key(run):
    """Meilleure partie : le plus de niveaux réussis, puis le premier à avoir atteint ce niveau."""
    return (-run.found_count, _reached_at(run))


def _tokens_payload(player):
    return {
        "tokens": player.tokens,
        "max_tokens": endless.MAX_TOKENS,
        "next_token_at": endless.next_token_at(player),
    }


################################################################################
#####  ENDPOINTS  ##############################################################
################################################################################

@api_view(["GET"])
@endless_endpoint
def endless_state(request, game):
    player = endless.get_player(request.user, game=game)
    endless.refresh_tokens(player)
    player.save(update_fields=["tokens", "tokens_refreshed_at"])

    runs = EndlessRun.objects.filter(user=request.user, game=game)
    counted = list(endless.counted(runs))
    best = min(counted, key=_best_key) if counted else None
    active = runs.filter(status=EndlessRun.STATUS_ACTIVE).first()

    if active and ENGINES[game].repair(active):
        active.save()

    return Response({
        **_tokens_payload(player),
        "best": {"found_count": best.found_count, "errors_total": best.errors_total, "level": best.level} if best else None,
        "run": serialize_run(active) if active else None,
        "badges_to_celebrate": endless.badges_to_celebrate(request.user),
    })


@api_view(["POST"])
@endless_endpoint
def endless_badge_seen(request, game):
    """Animation d'un badge vue : {game, tier}. Elle ne sera plus montrée, sur aucun appareil."""
    user = request.user
    tier = request.data.get("tier")
    if tier not in endless.BADGE_TIERS or endless.tier_rank(tier) > endless.tier_rank(user.endless_badges.get(game)):
        return Response({"error": "Badge inconnu."}, status=400)
    if endless.tier_rank(tier) > endless.tier_rank(user.celebrated_badges.get(game)):
        user.celebrated_badges = {**user.celebrated_badges, game: tier}
        user.save(update_fields=["celebrated_badges"])
    return Response({"celebrated_badges": user.celebrated_badges})


@api_view(["POST"])
@endless_endpoint
def endless_start(request, game):
    now = timezone.now()
    with transaction.atomic():
        player = endless.get_player(request.user, now, game)
        player = type(player).objects.select_for_update().get(pk=player.pk)

        if not endless.consume_token(player, now):
            player.save(update_fields=["tokens", "tokens_refreshed_at"])
            return Response({
                "error": "Plus de jeton de partie : le prochain arrive bientôt !",
                **_tokens_payload(player),
            }, status=403)

        # Une seule partie à la fois par jeu : celle en cours est terminée (son score compte quand même)
        EndlessRun.objects.select_for_update().filter(
            user=request.user, game=game, status=EndlessRun.STATUS_ACTIVE,
        ).update(status=EndlessRun.STATUS_ABANDONED, ended_at=now)

        run = EndlessRun(user=request.user, game=game, lives=endless.RULES[game].max_lives)
        if not ENGINES[game].start(run):
            transaction.set_rollback(True)  # le jeton et la partie en cours sont gardés
            return Response({"error": "Ce jeu n'a rien à faire deviner pour l'instant."}, status=503)
        run.save()
        player.save(update_fields=["tokens", "tokens_refreshed_at"])

    return Response({**_tokens_payload(player), "run": serialize_run(run)}, status=201)


@api_view(["POST"])
@endless_endpoint
def endless_guess(request, game):
    with transaction.atomic():
        # of=("self",) : on ne verrouille que la ligne de la partie, pas celle du joueur
        run = (
            EndlessRun.objects.select_for_update(of=("self",))
            .select_related("user")
            .filter(user=request.user, game=game, status=EndlessRun.STATUS_ACTIVE)
            .first()
        )
        if run is None:
            return Response({"error": "Aucune partie en cours."}, status=404)

        if ENGINES[game].repair(run):
            run.save()
            return Response({"error": "Cette question n'existe plus : recharge la page."}, status=409)

        result = ENGINES[game].guess(run, request.data)
        if isinstance(result, Response):  # proposition refusée : la partie ne change pas
            return result
        run.save()

    return Response({**result, "run": serialize_run(run)})


@api_view(["GET"])
@endless_endpoint
def endless_leaderboard(request, game):
    best_by_user = {}
    runs = endless.counted(EndlessRun.objects.filter(game=game, found_count__gt=0)).select_related("user")
    for run in runs:
        current = best_by_user.get(run.user_id)
        if current is None or _best_key(run) < _best_key(current):
            best_by_user[run.user_id] = run

    ordered = sorted(best_by_user.values(), key=_best_key)
    rows = []
    # Départage par date (premier à atteindre le niveau) : pas d'ex æquo
    for rank, run in enumerate(ordered, start=1):
        rows.append({
            "rank": rank,
            **player_card(run.user),
            "found_count": run.found_count,
            "level": run.level,
            "errors_total": run.errors_total,
            "is_me": run.user_id == request.user.id,
        })
    return Response(rows)
