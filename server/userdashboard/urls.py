from django.urls import path

from . import views

urlpatterns = [
    path('profile/<str:user_id>/', views.profile),
    path('messages/<str:user_id>/', views.messages),
]
