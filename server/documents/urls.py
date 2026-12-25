from django.urls import path

from . import views

urlpatterns = [
    path('search/', views.search),
    path('vehicle/<str:plate>/', views.vehicle),
    path('waiting/', views.waiting),
    path('check/', views.check),
    path('send-notice/', views.send_notice),
]
