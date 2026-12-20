"""Apply the CV multipart count limit while Starlette is parsing headers."""

from fastapi.routing import APIRoute


class BoundedUploadRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()
        is_cv_upload = self.path.endswith("/cv/extract")

        async def bounded_handler(request):
            if is_cv_upload:
                # FastAPI reuses this cached form and owns its normal close callback.
                # Preserve bounded legacy metadata (e.g. vision_enabled), still ignored by the endpoint.
                await request.form(max_files=1, max_fields=8)
            return await handler(request)

        return bounded_handler
