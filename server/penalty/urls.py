from django.urls import path

from . import views

urlpatterns = [
    path('data/', views.data),
    path('details/<str:violation_id>/', views.details),
    path('remind/<str:violation_id>/', views.remind),
    path('cancel/<str:violation_id>/', views.cancel),
]
