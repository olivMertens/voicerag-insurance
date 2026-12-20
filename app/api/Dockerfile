FROM python:3.12-slim

# Install uv for fast dependency management
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

WORKDIR /app/api

# Optional Python package index mirror (for networks that block pypi.org).
ARG PIP_INDEX_URL=

# Install dependencies first (cache layer)
COPY requirements.txt .
RUN if [ -n "$PIP_INDEX_URL" ]; then export UV_DEFAULT_INDEX="$PIP_INDEX_URL"; fi \
    && uv pip install --system --no-cache -r requirements.txt

# Copy only Python source files and data
COPY *.py ./
COPY data/ ./data/

EXPOSE 8765
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8765"]