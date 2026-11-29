from django.contrib.auth import logout


class EnforceActiveUserMiddleware:
    """Ends a blocked account's session on its very next request. Django's
    session framework doesn't do this on its own -- flipping is_active to
    False (accounts.services.set_member_active) only stops a *future*
    authenticate() call, since the default ModelBackend.get_user() used to
    resolve an already-logged-in session never re-checks is_active. Without
    this, a blocked member could keep using the app until they happened to
    log out or the session expired naturally."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.user.is_authenticated and not request.user.is_active:
            logout(request)
        return self.get_response(request)
