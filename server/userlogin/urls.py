from django.urls import path

from . import views

urlpatterns = [
    path('send-otp/', views.send_otp),
    path('verify-otp/', views.verify_otp),
    path('register/', views.register),
    path('face-login/', views.face_login),
    path('update-face/', views.update_face),
]
