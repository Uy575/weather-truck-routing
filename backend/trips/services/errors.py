class UpstreamError(Exception):
    """A third-party API failed or returned something unusable.

    `message` is safe to show to the user; details go to the server log only.
    """

    def __init__(self, service: str, message: str) -> None:
        super().__init__(f"{service}: {message}")
        self.service = service
        self.message = message


class NoRouteError(Exception):
    """The routing API found no drivable route between the two points."""
