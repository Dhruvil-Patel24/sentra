from django.urls import path

from . import views

urlpatterns = [
    path('cameras/', views.cameras),
    path('cameras/<str:camera_id>/', views.camera),
    path('cameras/<str:camera_id>/look/', views.look),
]
