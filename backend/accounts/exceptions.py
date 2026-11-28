from rest_framework import exceptions
from rest_framework.views import exception_handler as drf_exception_handler


def exception_handler(exc, context):
    response = drf_exception_handler(exc, context)
    if isinstance(exc, (exceptions.NotAuthenticated, exceptions.AuthenticationFailed)):
        response.data = {"code": "not_authenticated"}
    elif isinstance(exc, exceptions.PermissionDenied):
        response.data = {"code": "forbidden"}
    return response
