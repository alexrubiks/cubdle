"""
Validation des pseudos.

Liste blanche : lettres (tous alphabets, accents compris), chiffres, espace et - _ . ' ( )
=> pas d'émojis ni de symboles, donc impossible d'imiter le badge ❤️ des soutiens
(ou la couronne 👑) dans son pseudo. Même règle côté front (frontend/src/utils/pseudo.js).
"""
import re
import unicodedata

PSEUDO_MAX_LENGTH = 30
ALLOWED_PUNCTUATION = set(" -_.'’()")
ALLOWED_HELP = "lettres, chiffres, espaces et - _ . ' ( )"


def validate_pseudo(raw):
    """Renvoie (pseudo_nettoyé, None) si valide, (None, message d'erreur) sinon."""
    pseudo = unicodedata.normalize("NFC", raw or "")
    pseudo = re.sub(r"\s+", " ", pseudo).strip()

    if not pseudo:
        return None, "Le pseudo ne peut pas être vide."

    if len(pseudo) > PSEUDO_MAX_LENGTH:
        return None, f"Le pseudo est trop long ({PSEUDO_MAX_LENGTH} caractères max)."

    if any(not (c.isalnum() or c in ALLOWED_PUNCTUATION) for c in pseudo):
        return None, f"Caractères autorisés : {ALLOWED_HELP}."

    if not any(c.isalnum() for c in pseudo):
        return None, "Le pseudo doit contenir au moins une lettre ou un chiffre."

    return pseudo, None


# ── Unicité ─────────────────────────────────────────────────────────────────
# Deux pseudos sont « les mêmes » sans tenir compte des majuscules, des accents
# ni des espaces : « Samuel Jéhanno » = « samuel  jehanno ».

def pseudo_key(pseudo):
    text = unicodedata.normalize("NFKD", pseudo or "")
    text = "".join(c for c in text if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", text).strip().casefold()


def pseudo_taken(pseudo, exclude_user_id=None):
    """Un AUTRE compte porte déjà ce pseudo (petite base : comparaison en Python)."""
    from core.models import User  # import local : pas de boucle d'imports

    key = pseudo_key(pseudo)
    others = User.objects.exclude(pk=exclude_user_id) if exclude_user_id else User.objects.all()
    return any(pseudo_key(p) == key for p in others.values_list("pseudo", flat=True))


def unique_pseudo(base):
    """Pseudo libre à partir du nom WCA : « Nom », sinon « Nom 2 », « Nom 3 »…"""
    base = re.sub(r"\s+", " ", base or "").strip()[:PSEUDO_MAX_LENGTH] or "Cubeur"
    if not pseudo_taken(base):
        return base
    n = 2
    while True:
        suffix = f" {n}"
        candidate = base[: PSEUDO_MAX_LENGTH - len(suffix)].rstrip() + suffix
        if not pseudo_taken(candidate):
            return candidate
        n += 1
