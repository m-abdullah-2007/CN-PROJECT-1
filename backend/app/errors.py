import logging

from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("chat")


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


def envelope(ok_flag: bool, data=None, error=None) -> dict:
    return {"ok": ok_flag, "data": data, "error": error}


def ok(data=None) -> dict:
    return envelope(True, data)


def install_handlers(app) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(request, exc: ApiError):
        return JSONResponse(
            envelope(
                False, error={"code": exc.code, "message": exc.message}
            ),
            status_code=exc.status,
        )

    @app.exception_handler(RequestValidationError)
    # FastAPI would return 422; the PDF wants 400
    async def _validation(request, exc: RequestValidationError):
        return JSONResponse(
            envelope(
                False,
                error={
                    "code": "validation_error",
                    "message": "Invalid input",
                    "details": jsonable_encoder(exc.errors()),
                },
            ),
            status_code=400,
        )

    @app.exception_handler(StarletteHTTPException)
    # 404 and similar
    async def _http(request, exc: StarletteHTTPException):
        return JSONResponse(
            envelope(
                False,
                error={"code": "http_error", "message": str(exc.detail)},
            ),
            status_code=exc.status_code,
        )

    @app.exception_handler(Exception)
    # unexpected errors, e.g. database down -> 500
    async def _unhandled(request, exc: Exception):
        log.exception("unhandled error")
        return JSONResponse(
            envelope(
                False,
                error={"code": "server_error", "message": "Internal server error"},
            ),
            status_code=500,
        )