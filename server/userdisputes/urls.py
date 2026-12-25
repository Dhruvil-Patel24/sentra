from django.urls import path

from . import views

urlpatterns = [
    path('submit/<str:user_id>/', views.submit),
    path('history/<str:user_id>/', views.own_history),
    path('history/', views.all_history),
    path('decide/<str:dispute_id>/', views.decide),
]
