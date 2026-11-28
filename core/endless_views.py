"""
Mode illimité (nom de code : endless) — API. Réservé aux joueurs connectés,
disponible à partir du lancement de la maj de décembre.

GET  endless/              état : jetons, record perso, partie en cours
POST endless/start/        dépense un jeton et lance une partie (termine celle en cours)
POST endless/guess/        {cubeur_id}
GET  endless/leaderboard/  meilleure partie de chaque joueur
"""
from functools import wraps

from django.db import transaction
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from core import endless
from core.dates import is_launched
from core.models import Cubeur, EndlessRun
from core.views import build_hint, cubeur_comparison


def endless_endpoint(view):
    @wraps(view)
    def wrapper(request, *args, **kwargs):
        if not is_launched():
            return Response({"error": "Bientôt disponible."}, status=404)
        if not getattr(request.user, "is_authenticated", False):
            return Response({"error": "Connecte-toi avec ton compte WCA pour jouer."}, status=401)
        return view(request, *args, **kwargs)
    return wrapper


################################################################################
#####  SÉRIALISATION  ##########################################################
################################################################################

def _name(cubeur):
    return f"{cubeur.first_name} {cubeur.last_name}"


def _row(cubeur, target):
    return {"id": cubeur.id, "name": _name(cubeur), "comparison": cubeur_comparison(cubeur, target)}


def _cubeur_card(cubeur):
    return {"id": cubeur.id, "wca_id": cubeur.wca_id, "name": _name(cubeur), "avatar_url": cubeur.avatar_url}


def serialize_run(run):
    data = {
        "id": run.id,
        "status": run.status,
        "level": run.level,
        "lives": run.lives,
        "max_lives": endless.MAX_LIVES,
        "found_count": run.found_count,
        "errors_total": run.errors_total,
        "awaiting_starter": run.awaiting_starter,
    }

    if run.status == EndlessRun.STATUS_ACTIVE:
        target = run.target
        guessed = {c.id: c for c in Cubeur.objects.filter(id__in=run.guesses)}
        data.update({
            "base": _row(run.base, target) if run.base else None,
            "guesses": [_row(guessed[gid], target) for gid in run.guesses if gid in guessed],
            "hint": endless_hint(run),
            # pour l'autocomplete : déjà proposés + anciens cubeurs trouvés (jamais le cubeur en cours !)
            "exclude_ids": run.targets[:-1] + run.guesses,
        })
    else:
        found_ids = run.targets[:run.found_count]
        found = {c.id: c for c in Cubeur.objects.filter(id__in=found_ids)}
        data.update({
            "answer": _cubeur_card(run.target),
            "chain": [_name(found[cid]) for cid in found_ids if cid in found],
            "ended_at": run.ended_at,
        })
    return data


def endless_hint(run):
    return build_hint(_name(run.target), len(run.guesses), first_at=endless.HINT_FIRST_AT, every=endless.HINT_EVERY)


def _best_key(run):
    """Meilleure partie : le plus de cubeurs trouvés, puis le moins d'erreurs, puis la plus ancienne."""
    return (-run.found_count, run.errors_total, run.started_at)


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
def endless_state(request):
    player = endless.get_player(request.user)
    endless.refresh_tokens(player)
    player.save(update_fields=["tokens", "tokens_refreshed_at"])

    runs = list(EndlessRun.objects.filter(user=request.user).select_related("target", "base"))
    best = min(runs, key=_best_key) if runs else None
    active = next((r for r in runs if r.status == EndlessRun.STATUS_ACTIVE), None)

    return Response({
        **_tokens_payload(player),
        "best": {"found_count": best.found_count, "errors_total": best.errors_total} if best else None,
        "run": serialize_run(active) if active else None,
    })


@api_view(["POST"])
@endless_endpoint
def endless_start(request):
    now = timezone.now()
    with transaction.atomic():
        player = endless.get_player(request.user, now)
        player = type(player).objects.select_for_update().get(pk=player.pk)

        if not endless.consume_token(player, now):
            player.save(update_fields=["tokens", "tokens_refreshed_at"])
            return Response({
                "error": "Plus de jeton de partie : le prochain arrive bientôt !",
                **_tokens_payload(player),
            }, status=403)

        # Une seule partie à la fois : celle en cours est terminée (son score compte quand même)
        EndlessRun.objects.select_for_update().filter(
            user=request.user, status=EndlessRun.STATUS_ACTIVE,
        ).update(status=EndlessRun.STATUS_ABANDONED, ended_at=now)

        target = endless.pick_target(level=1)
        if target is None:
            return Response({"error": "Aucun cubeur disponible."}, status=503)

        run = EndlessRun.objects.create(
            user=request.user, lives=endless.MAX_LIVES, target=target, targets=[target.id],
        )
        player.save(update_fields=["tokens", "tokens_refreshed_at"])

    return Response({**_tokens_payload(player), "run": serialize_run(run)}, status=201)


@api_view(["POST"])
@endless_endpoint
def endless_guess(request):
    guessed_id = request.data.get("cubeur_id")
    try:
        guessed = Cubeur.objects.get(id=int(guessed_id))
    except (TypeError, ValueError, Cubeur.DoesNotExist):
        return Response({"error": "Cubeur introuvable."}, status=404)

    with transaction.atomic():
        run = (
            EndlessRun.objects.select_for_update()
            .select_related("target", "base")
            .filter(user=request.user, status=EndlessRun.STATUS_ACTIVE)
            .first()
        )
        if run is None:
            return Response({"error": "Aucune partie en cours."}, status=404)

        already = {run.base_id, *run.guesses, *run.targets[:-1]}
        if guessed.id in already:
            return Response({"error": "Ce cubeur a déjà été proposé."}, status=400)

        target = run.target
        guess_row = _row(guessed, target)
        payload = {"correct": guessed.id == target.id, "guess": guess_row}

        if guessed.id == target.id:
            run.found_count += 1
            run.lives = min(endless.MAX_LIVES, run.lives + 1)
            run.base = target
            run.guesses = []
            next_target = endless.pick_target(level=run.level, exclude_ids=run.targets)
            if next_target is None:  # plus aucun cubeur à tirer : partie terminée, invaincue
                run.status = EndlessRun.STATUS_LOST
                run.ended_at = timezone.now()
            else:
                run.target = next_target
                run.targets = run.targets + [next_target.id]
            payload["found"] = _cubeur_card(target)
        elif run.awaiting_starter:
            # Starter : 1re proposition de la partie, gratuite. Ratée, elle devient
            # la ligne de départ du niveau 1 (comme un cubeur trouvé aux niveaux suivants).
            run.base = guessed
            payload["starter"] = True
        else:
            run.lives -= 1
            run.errors_total += 1
            run.guesses = run.guesses + [guessed.id]
            if run.lives <= 0:
                run.status = EndlessRun.STATUS_LOST
                run.ended_at = timezone.now()

        run.save()

    payload["run"] = serialize_run(run)
    return Response(payload)


@api_view(["GET"])
@endless_endpoint
def endless_leaderboard(request):
    best_by_user = {}
    runs = EndlessRun.objects.filter(found_count__gt=0).select_related("user")
    for run in runs:
        current = best_by_user.get(run.user_id)
        if current is None or _best_key(run) < _best_key(current):
            best_by_user[run.user_id] = run

    ordered = sorted(best_by_user.values(), key=_best_key)
    rows, rank, previous = [], 0, None
    for i, run in enumerate(ordered, start=1):
        key = (run.found_count, run.errors_total)
        if key != previous:  # ex æquo : même rang (à la WCA)
            rank, previous = i, key
        rows.append({
            "rank": rank,
            "pseudo": run.user.pseudo,
            "is_supporter": run.user.is_supporter,
            "found_count": run.found_count,
            "errors_total": run.errors_total,
            "is_me": run.user_id == request.user.id,
        })
    return Response(rows)
