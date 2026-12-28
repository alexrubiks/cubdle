"""
Page « Nouveautés » : mêmes clés que utils/news.js (frontend). Ce que chacun a coché est gardé dans
User.seen_announcements (les comptes contiennent aussi d'anciennes clés de décembre, sans effet).
"""

NEWS = ("news_online", "news_infinite", "news_badges", "news_profile", "news_notifications",
        "news_archives", "news_base_guess")
ANNOUNCEMENTS = {*NEWS, "new_year"}  # « new_year » : message d'accueil du 1er janvier
