"""Score de notoriété (Cubeur du jour + mode infini)."""
from unittest.mock import patch

from django.core.cache import cache
from django.test import SimpleTestCase, TestCase

from core.cubeur_weight import EVENT_GROUPS, base_score, drawable_cubeurs, daily_weights, scores_for
from core.endless import popularity_order
from core.management.commands.generate_daily_challenge import Command as GenerateCommand
from core.models import Cubeur, CubeurRanking, Event

SIZES = {slug: 1000 for slugs in EVENT_GROUPS.values() for slug in slugs} | {"555bf": 30, "444bf": 73}
ONE_PER_GROUP = [slugs[0] for slugs in EVENT_GROUPS.values()]


def score(ranks, **kwargs):
    return base_score(ranks, SIZES, **kwargs)


class BaseScoreTests(SimpleTestCase):
    def test_group_keeps_most_points_not_best_rank(self):
        """23e au 3BLD vaut plus que 15e au 5BLD, où il n'y a presque personne."""
        self.assertGreater(score({"333bf": 23}), score({"555bf": 15}))
        self.assertEqual(score({"333bf": 23, "555bf": 15}), score({"333bf": 23}))

    def test_extra_event_in_a_group_never_costs_points(self):
        for rank in (1, 10, 30):
            self.assertGreaterEqual(score({"333bf": 23, "555bf": rank}), score({"333bf": 23}))

    def test_top_5_and_top_10_stand_out_then_it_flattens(self):
        s = {rank: score({"pyram": rank}) for rank in (2, 5, 10, 40, 90)}
        self.assertGreater(s[5], 0.75 * s[2])
        self.assertGreater(s[10], 3 * s[40])
        self.assertLess(s[40] - s[90], 25)

    def test_30th_everywhere_beats_one_good_event(self):
        everywhere = score(dict.fromkeys(ONE_PER_GROUP, 30))
        self.assertGreater(everywhere, score({"333": 5}))
        self.assertGreater(score({"333": 1}), everywhere)

    def test_national_best_bonus_counts_once(self):
        gap_one = score({"skewb": 1}) - score({"skewb": 2})
        self.assertGreater(gap_one, 150)
        gap_two = score({"skewb": 1, "pyram": 1}) - score({"skewb": 1, "pyram": 2})
        self.assertLess(gap_two, 10)

    def test_experience_helps_up_to_a_maximum(self):
        self.assertAlmostEqual(score({"333": 50}, competitions=100, medals=200) - score({"333": 50}), 120)
        self.assertEqual(score({}, competitions=100, medals=200), score({}, competitions=300, medals=900))

    def test_never_below_1(self):
        self.assertEqual(score({}), 1)


class ScoresForTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.events = {
            slug: Event.objects.update_or_create(slug=slug, defaults={"name": slug})[0] for slug in ("333", "333bf")
        }

    def cubeur(self, n, *rankings, **kwargs):
        c = Cubeur.objects.create(wca_id=f"2020T{n:03d}01", first_name="A", last_name=str(n), wca_year=2020, **kwargs)
        for slug, result_type, rank in rankings:
            CubeurRanking.objects.create(
                cubeur=c, event=self.events[slug], result_type=result_type, national_rank=rank)
        return c

    def test_average_for_333_and_single_for_blind(self):
        self.cubeur(0, ("333", "average", 400), ("333bf", "single", 400))  # épreuves « pleines »
        average = self.cubeur(1, ("333", "average", 5), ("333", "single", 90))
        single_only = self.cubeur(2, ("333", "single", 5))
        blind = self.cubeur(3, ("333bf", "single", 5), ("333bf", "average", 90))
        s = scores_for([average.id, single_only.id, blind.id])
        self.assertEqual(s[average.id], s[blind.id])
        self.assertEqual(s[single_only.id], 1)

    def test_daily_weights_follow_the_list_order(self):
        weak = self.cubeur(1, ("333", "average", 300))
        strong = self.cubeur(2, ("333", "average", 1), competition_count=50, gold_count=20)
        w = daily_weights([weak, strong])
        self.assertGreater(w[1], w[0])
        self.assertEqual(daily_weights([strong, weak]), w[::-1])

    def test_constant_number_of_queries(self):
        ids = [self.cubeur(n, ("333", "average", n)).id for n in range(1, 11)]
        with self.assertNumQueries(3):
            scores_for(ids)

    def test_drawn_cubeur_is_80th_or_better_in_one_event(self):
        in_80 = self.cubeur(1, ("333", "average", 80), ("333bf", "single", 95))
        self.cubeur(2, ("333", "average", 81), ("333bf", "single", 100))
        self.cubeur(3, ("333", "single", 10), ("333", "average", 90))  # 10e au single : pas le classement affiché
        self.cubeur(4, ("333", "average", 1), is_active=False)
        self.assertEqual(list(drawable_cubeurs()), [in_80])
        with patch("core.management.commands.generate_daily_challenge.random.choices",
                   side_effect=lambda items, weights, k: items):
            self.assertEqual(GenerateCommand()._pick_cubeur(), in_80)
        cache.clear()
        self.assertEqual(popularity_order(), [in_80.id])  # mode infini : même liste
