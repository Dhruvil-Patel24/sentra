from django.urls import path

from . import views

urlpatterns = [
    path('history/<str:user_id>/', views.history),
    path('details/<str:user_id>/<str:violation_id>/', views.details),
    path('pay/<str:user_id>/', views.pay),
]
