from rest_framework import authentication


class SessionAuthentication(authentication.SessionAuthentication):
    # DRF downgrades every 401 to 403 when this returns None, which would make
    # "no session" and "wrong role" indistinguishable to the frontend.
    def authenticate_header(self, request):
        return "Session"
