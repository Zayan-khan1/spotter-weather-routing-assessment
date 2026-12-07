import json
import logging

from django.conf import settings
from django.http import FileResponse, HttpResponse, JsonResponse
from django.views.decorators.http import require_GET, require_POST, require_safe

from .planning import make_plan
from .providers import ServiceUnavailable

logger = logging.getLogger(__name__)


@require_safe
def index(request):
    page = settings.BASE_DIR / "web" / "dist" / "index.html"
    if not page.exists():
        return HttpResponse("Build the React app with npm ci && npm run build in web/.", status=503)
    return FileResponse(page.open("rb"), content_type="text/html")


@require_GET
def health(request):
    return JsonResponse({"status": "ok"})


@require_POST
def plan(request):
    if request.content_type != "application/json":
        return JsonResponse({"error": "Use application/json."}, status=415)
    try:
        payload = json.loads(request.body)
        if not isinstance(payload, dict):
            raise ValueError("Send the trip details as a JSON object.")
        return JsonResponse(make_plan(payload), json_dumps_params={"allow_nan": False})
    except (ValueError, UnicodeDecodeError) as error:
        return JsonResponse({"error": str(error)}, status=400)
    except ServiceUnavailable as error:
        logger.warning("Plan provider failed: %s", error, exc_info=True)
        return JsonResponse({"error": str(error)}, status=502)
