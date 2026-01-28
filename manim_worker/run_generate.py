import json
import logging
import os
import sys
import time
import uuid
import tempfile
import shutil
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from ai_code_generator import generate_manim_code
from manim_executor import execute_manim_code

logging.basicConfig(level=os.environ.get("MANIM_WORKER_LOG_LEVEL", "INFO"), stream=sys.stderr)
logger = logging.getLogger("manim_worker")


def _read_payload() -> dict:
    if len(sys.argv) > 1:
        with open(sys.argv[1], "r", encoding="utf-8") as handle:
            return json.load(handle)

    raw = sys.stdin.read()
    if not raw.strip():
        raise ValueError("No input provided to manim worker")
    return json.loads(raw)


def _normalize_token_usage(token_usage):
    if not token_usage:
        return None
    usage = dict(token_usage)
    if "prompt_tokens" not in usage and "input_tokens" in usage:
        usage["prompt_tokens"] = usage["input_tokens"]
    if "completion_tokens" not in usage and "output_tokens" in usage:
        usage["completion_tokens"] = usage["output_tokens"]
    return usage


def main() -> int:
    started_at = time.time()
    try:
        payload = _read_payload()
        prompt = (payload.get("prompt") or "").strip()
        if not prompt:
            raise ValueError("Missing required field: prompt")

        quality = payload.get("quality", "480p")
        model = payload.get("model", "gemini-3-pro-preview")
        mode = payload.get("mode", "landscape")
        conversation_history = payload.get("conversation_history") or []

        output_dir = payload.get("output_dir") or os.environ.get("MANIM_OUTPUT_DIR") or "./storage/videos"
        output_dir = str(Path(output_dir).expanduser().resolve())
        os.makedirs(output_dir, exist_ok=True)

        job_id = payload.get("job_id") or str(uuid.uuid4())
        output_filename = payload.get("output_filename") or f"manim-{job_id}.mp4"
        final_path = os.path.join(output_dir, output_filename)

        with tempfile.TemporaryDirectory() as temp_dir:
            logger.info("Generating Manim code...")
            manim_code, token_usage = generate_manim_code(
                prompt,
                model=model,
                conversation_history=conversation_history,
                mode=mode
            )
            logger.info("Rendering Manim video...")
            video_path = execute_manim_code(manim_code, temp_dir, quality, mode)
            if not video_path or not os.path.exists(video_path):
                raise RuntimeError("Video rendering failed: output file missing")
            shutil.move(video_path, final_path)

        duration_ms = int((time.time() - started_at) * 1000)
        token_usage = _normalize_token_usage(token_usage)

        result = {
            "job_id": job_id,
            "status": "completed",
            "quality": quality,
            "model": model,
            "mode": mode,
            "generated_code": manim_code,
            "token_usage": token_usage,
            "video_path": final_path,
            "video_filename": output_filename,
            "duration_ms": duration_ms,
        }
        print(json.dumps(result, ensure_ascii=True), flush=True)
        return 0
    except Exception as exc:
        logger.exception("Manim worker failed")
        error_payload = {
            "status": "failed",
            "error": str(exc)
        }
        print(json.dumps(error_payload, ensure_ascii=True), flush=True)
        return 1


if __name__ == "__main__":
    sys.exit(main())
