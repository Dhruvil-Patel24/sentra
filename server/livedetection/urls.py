from django.urls import path

from . import views

urlpatterns = [
    path('frame/', views.frame),
    path('photo/', views.photo),
    path('violations/', views.violations),
    path('process-violation/', views.process_violation),
    path('model/', views.model),
    path('train-model/', views.train_model),
    path('stop-training/', views.stop_training),
    path('training-status/', views.training_status),
]
