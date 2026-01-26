# GPU-enabled backend image with CUDA + PyTorch
FROM pytorch/pytorch:2.3.1-cuda12.1-cudnn8-runtime

WORKDIR /app

# Basic build tools
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
 && rm -rf /var/lib/apt/lists/*

# Install Python dependencies (torch is already in the base image)
COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

# App code
COPY backend/app ./backend/app
COPY backend/openai_runner.py ./backend/openai_runner.py
COPY backend/Leonardo ./backend/Leonardo

# Test runner script at repo root (used by tooling)
COPY Test.py ./Test.py

EXPOSE 10001
# Added --timeout-keep-alive for handling slow NetBox requests with many ports
CMD ["uvicorn", "backend.app.main:app", "--host", "0.0.0.0", "--port", "10001", "--timeout-keep-alive", "120"]
