from django.urls import path

from . import views

urlpatterns = [
    path('list/<str:user_id>/', views.own_list),
    path('add/<str:user_id>/', views.add),
    path('upload-document/<str:user_id>/', views.upload_document),
]
