FROM python:3.12-slim

WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
RUN useradd --system --create-home app
COPY --chown=app:app app.py ./
COPY --chown=app:app static/ ./static/

USER app
ENV PORT=3000
EXPOSE 3000
CMD ["sh", "-c", "exec waitress-serve --listen=0.0.0.0:${PORT} app:app"]
