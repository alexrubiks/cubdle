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
from core.admin_api import has_early_access
from core.dates import is_launched
from core.models import Cubeur, EndlessRun
from core.views import build_hint, cubeur_comparison


def endless_endpoint(view):
    @wraps(view)
    def wrapper(request, *args, **kwargs):
        # Avant le lancement : seulement les admins et les bêta-testeurs (accès anticipé)
        if not is_launched() and not has_early_access(request.user):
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


def _row(cubeur, target, kind="guess"):
    """kind : base (ligne de départ) | guess (mauvaise proposition) | found (cubeur trouvé)."""
    return {"id": cubeur.id, "name": _name(cubeur), "kind": kind, "comparison": cubeur_comparison(cubeur, target)}


def _used_ids(run):
    """Cubeurs qui ne peuvent plus être proposés : starter, départ, propositions du niveau, anciens cubeurs trouvés."""
    ids = set(run.guesses) | set(run.targets[:-1])
    if run.starter_id:
        ids.add(run.starter_id)
    if run.base_id:
        ids.add(run.base_id)
    return ids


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
        "history": run.history,
    }

    if run.status == EndlessRun.STATUS_ACTIVE:
        target = run.target
        guessed = {c.id: c for c in Cubeur.objects.filter(id__in=run.guesses)}
        data.update({
            "base": _row(run.base, target, "base") if run.base and target else None,
            "guesses": [_row(guessed[gid], target) for gid in run.guesses if gid in guessed] if target else [],
            "hint": endless_hint(run) if target else "",
            # pour l'autocomplete (jamais le cubeur en cours !)
            "exclude_ids": sorted(_used_ids(run)),
        })
    else:
        data.update({
            "answer": _cubeur_card(run.target) if run.target else None,
            # « Antoine Bertrand (2) » : essais = mauvaises propositions + la bonne
            "chain": [{"name": lvl["target"]["name"], "attempts": lvl["attempts"]} for lvl in run.history],
            "ended_at": run.ended_at,
        })
        if run.target:
            # niveau perdu, pour « afficher la partie »
            guessed = {c.id: c for c in Cubeur.objects.filter(id__in=run.guesses)}
            data["last_level"] = {
                "level": run.level,
                "target": {"id": run.target.id, "name": _name(run.target)},
                "rows": ([_row(run.base, run.target, "base")] if run.base else [])
                + [_row(guessed[gid], run.target) for gid in run.guesses if gid in guessed],
            }
    return data


def endless_hint(run):
    return build_hint(_name(run.target), len(run.guesses), first_at=endless.HINT_FIRST_AT, every=endless.HINT_EVERY)


def _reached_at(run):
    """Moment où la partie a atteint son niveau (anciennes parties : fin, sinon début)."""
    return run.level_reached_at or run.ended_at or run.started_at


def _best_key(run):
    """Meilleure partie : le plus de cubeurs trouvés, puis le premier à avoir atteint ce niveau."""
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
def endless_state(request):
    player = endless.get_player(request.user)
    endless.refresh_tokens(player)
    player.save(update_fields=["tokens", "tokens_refreshed_at"])

    runs = EndlessRun.objects.filter(user=request.user).select_related("target", "base")
    counted = list(endless.counted(runs))
    best = min(counted, key=_best_key) if counted else None
    active = runs.filter(status=EndlessRun.STATUS_ACTIVE).first()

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

        # Le cubeur à trouver n'est tiré qu'après le starter (pas de coup de bol possible)
        run = EndlessRun.objects.create(user=request.user, lives=endless.MAX_LIVES)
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
            # of=("self",) : PostgreSQL refuse FOR UPDATE sur le côté nullable d'un LEFT JOIN
            # (target et base sont nullables) ; on ne verrouille que la ligne de la partie
            EndlessRun.objects.select_for_update(of=("self",))
            .select_related("target", "base")
            .filter(user=request.user, status=EndlessRun.STATUS_ACTIVE)
            .first()
        )
        if run is None:
            return Response({"error": "Aucune partie en cours."}, status=404)

        if guessed.id in _used_ids(run):
            return Response({"error": "Ce cubeur a déjà été proposé."}, status=400)

        if run.awaiting_starter:
            # Starter : gratuit, il devient la ligne de départ du niveau 1 ;
            # le cubeur à trouver est tiré maintenant, sans jamais pouvoir être le starter.
            target = endless.pick_target(level=1, exclude_ids=[guessed.id])
            if target is None:
                return Response({"error": "Aucun cubeur disponible."}, status=503)
            run.starter = guessed
            run.base = guessed
            run.target = target
            run.targets = [target.id]
            run.save()
            return Response({"correct": False, "starter": True, "run": serialize_run(run)})

        target = run.target
        correct = guessed.id == target.id
        guess_row = _row(guessed, target, "found" if correct else "guess")
        payload = {"correct": correct, "guess": guess_row}

        if correct:
            # Niveau terminé : on l'archive avec ses cases (pour réafficher la partie)
            previous = {c.id: c for c in Cubeur.objects.filter(id__in=run.guesses)}
            rows = ([_row(run.base, target, "base")] if run.base else []) \
                + [_row(previous[gid], target) for gid in run.guesses if gid in previous] \
                + [guess_row]
            run.history = run.history + [{
                "level": run.level,
                "target": {"id": target.id, "name": _name(target)},
                "attempts": len(run.guesses) + 1,
                "rows": rows,
            }]

            run.found_count += 1
            run.level_reached_at = timezone.now()
            run.lives = min(endless.MAX_LIVES, run.lives + 1)
            run.base = target
            run.guesses = []
            exclude = set(run.targets) | ({run.starter_id} if run.starter_id else set())
            next_target = endless.pick_target(level=run.level, exclude_ids=exclude)
            if next_target is None:  # plus aucun cubeur à tirer : partie terminée, invaincue
                run.status = EndlessRun.STATUS_LOST
                run.ended_at = timezone.now()
            else:
                run.target = next_target
                run.targets = run.targets + [next_target.id]
            payload["found"] = _cubeur_card(target)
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
    runs = endless.counted(EndlessRun.objects.filter(found_count__gt=0)).select_related("user")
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
            "user_id": run.user_id,
            "pseudo": run.user.pseudo,
            "is_supporter": run.user.is_supporter,
            "is_creator": run.user.is_creator,
            "found_count": run.found_count,
            "errors_total": run.errors_total,
            "is_me": run.user_id == request.user.id,
        })
    return Response(rows)
