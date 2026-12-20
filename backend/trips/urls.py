from django.urls import path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from . import views

urlpatterns = [
    path("health/", views.HealthView.as_view(), name="health"),
    path("geocode/", views.GeocodeView.as_view(), name="geocode"),
    path("plan/", views.PlanView.as_view(), name="plan"),
    path("heatmap/", views.HeatmapView.as_view(), name="heatmap"),
    # API documentation: the OpenAPI schema and a Swagger UI page to try requests from.
    path("schema/", SpectacularAPIView.as_view(), name="schema"),
    path("docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="docs"),
]
