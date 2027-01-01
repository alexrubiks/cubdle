from django.urls import path
from core import views, endless_views, admin_api, badges, comp_game, notifications, online_views, profiles

urlpatterns = [
    path("auth/me/", views.me),
    path("auth/wca/login/", views.wca_login),
    path("auth/wca/callback/", views.wca_callback),
    path("auth/update-pseudo/", views.update_pseudo),
    path("auth/base-guesses/", views.update_base_guesses),
    path("auth/announcements/", views.mark_announcement_seen),
    path("auth/profile/", profiles.update_profile),
    path("players/<int:pk>/", profiles.player_profile),

    path("badges/seen/", badges.badge_seen),
    path("badges/404/", badges.badge_404),

    path("notifications/", notifications.notification_settings),
    path("notifications/subscribe/", notifications.subscribe),
    path("notifications/unsubscribe/", notifications.unsubscribe),
    path("notifications/test/", notifications.send_test),

    path('daily/', views.daily_challenge),
    path('yesterday/', views.yesterday_challenge),
    path("progress/", views.daily_progress),
    path("progress/sync/", views.sync_daily_progress),
    path("scores/submit/", views.submit_score),
    path('location-guesses/', views.location_guesses),
    path("leaderboard/", views.daily_leaderboard),
    path("leaderboard/general/", views.general_leaderboard_view),
    path("progress/summary/", views.progress_summary),
    path("progress/streak/", views.progress_streak),

    path('guess/cubeur/', views.guess_cubeur),
    path('guess/competition/', views.guess_compet),
    path('guess/ranking/', views.guess_ranking),
    path('guess/podium/', views.guess_podium),
    path('guess/location/', views.guess_location),
    path('guess/nr/', views.guess_nr),
    path('hint/<str:game>/', views.hint_after_skip),

    path("cubeurs/<int:pk>/", views.cubeur_detail),
    path("competitions/<int:pk>/", views.competition_detail),

    path('cubeurs/search/', views.cubeur_search),
    path('competitions/search/', views.competition_search),
    path('nr/search/', views.nr_search),

    # Mode illimité (nom de code : endless)
    path('endless/', endless_views.endless_state),
    path('endless/start/', endless_views.endless_start),
    path('endless/guess/', endless_views.endless_guess),
    path('endless/badge-seen/', endless_views.endless_badge_seen),
    path('endless/leaderboard/', endless_views.endless_leaderboard),

    # Mode infini des compétitions (réservé à leurs inscrits)
    path('comps/', comp_game.my_comps),
    path('comps/<str:wca_id>/', comp_game.comp_state),
    path('comps/<str:wca_id>/guess/', comp_game.comp_guess),
    path('comps/<str:wca_id>/leaderboard/', comp_game.comp_leaderboard),

    # Jeu en ligne (404 hors admins et bêta-testeurs)
    path('online/status/', online_views.online_status),
    path('online/join/', online_views.online_join),
    path('online/leave/', online_views.online_leave),
    path('online/rooms/<str:code>/', online_views.online_room),
    path('online/teams/', online_views.online_teams),

    # Page /admin (404 pour tout compte non admin)
    path('admin/stats/', admin_api.admin_stats),
    path('admin/users/', admin_api.admin_users),
    path('admin/users/<int:pk>/', admin_api.admin_user_update),
    path('admin/teams/', admin_api.admin_teams),
    path('admin/teams/<int:pk>/', admin_api.admin_team_clear_name),
]