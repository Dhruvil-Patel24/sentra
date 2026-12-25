from django.urls import path

from . import views

urlpatterns = [
    path('stats/', views.stats),
    path('violation-trends/', views.trends),
]
