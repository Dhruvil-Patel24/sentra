from django.urls import include, path

from common import media, views

urlpatterns = [
    path('api/health/', views.health),
    path('api/rates/', views.rates),
    path('api/media/<str:key>/', media.serve),

    # Officers (admin app)
    path('api/authentication/', include('authentication.urls')),
    path('api/dashboard/', include('dashboard.urls')),
    path('api/livefeed/', include('livefeed.urls')),
    path('api/livedetection/', include('livedetection.urls')),
    path('api/penalty/', include('penalty.urls')),
    path('api/documents/', include('documents.urls')),

    # Citizens (user app)
    path('api/userlogin/', include('userlogin.urls')),
    path('api/userdashboard/', include('userdashboard.urls')),
    path('api/userviolations/', include('userviolations.urls')),
    path('api/userdisputes/', include('userdisputes.urls')),
    path('api/uservehicles/', include('uservehicles.urls')),
]
