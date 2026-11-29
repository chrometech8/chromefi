from django.urls import path

from payments.views import CheckoutCreateView, CheckoutStatusView, MyPurchasesView, XenditWebhookView

urlpatterns = [
    path("checkout/", CheckoutCreateView.as_view()),
    path("checkout/<str:reference_id>/", CheckoutStatusView.as_view()),
    path("mine/", MyPurchasesView.as_view()),
    path("webhook/xendit/", XenditWebhookView.as_view()),
]
