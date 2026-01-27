import os
import subprocess
import logging

logger = logging.getLogger(__name__)


def execute_manim_code(code: str, output_dir: str, quality: str = '480p', mode: str = 'landscape') -> str:
    """
    Execute Manim code and render video with specified quality

    Args:
        code: Python code containing Manim scene
        output_dir: Directory to save output video
        quality: Video quality ('480p', '720p', '1080p', '4k')
        mode: 'landscape' or 'portrait'

    Returns:
        Path to rendered video file
    """
    try:
        disable_latex = os.environ.get('MANIM_DISABLE_LATEX', '').lower() in {'1', 'true', 'yes'}

        if not disable_latex:
            # Set PATH to include TinyTeX binaries for LaTeX support (if available)
            latex_path = "/opt/TinyTeX/bin/x86_64-linux"
            current_path = os.environ.get('PATH', '')

            # Verify LaTeX is accessible
            import shutil
            latex_binary = shutil.which('latex')
            pdflatex_binary = shutil.which('pdflatex')

            if not latex_binary or not pdflatex_binary:
                # LaTeX not in PATH, add it
                if latex_path not in current_path:
                    os.environ['PATH'] = f"{latex_path}:{current_path}"
                    logger.info("Added %s to PATH", latex_path)
                    # Verify again
                    latex_binary = shutil.which('latex')
                    pdflatex_binary = shutil.which('pdflatex')

            logger.info("LaTeX binary: %s", latex_binary if latex_binary else 'NOT FOUND')
            logger.info("pdflatex binary: %s", pdflatex_binary if pdflatex_binary else 'NOT FOUND')

            if not latex_binary or not pdflatex_binary:
                logger.warning("LaTeX binaries not found; MathTex may fail.")
        else:
            logger.info("LaTeX disabled via MANIM_DISABLE_LATEX")

        # Validate Python syntax before writing to file
        try:
            compile(code, '<string>', 'exec')
        except SyntaxError as e:
            logger.error("Syntax error in generated code at line %s: %s", e.lineno, e.msg)
            raise Exception(
                f"Generated code has syntax error at line {e.lineno}: {e.msg}. The code may have been cut off or is incomplete."
            )

        # Create a temporary Python file with the Manim code
        code_file = os.path.join(output_dir, "scene.py")
        with open(code_file, 'w', encoding='utf-8') as f:
            f.write(code)

        logger.info("Wrote Manim code to: %s", code_file)

        # Set Manim output directory
        media_dir = os.path.join(output_dir, "media")
        os.makedirs(media_dir, exist_ok=True)

        # Map quality to Manim flags
        quality_flags = {
            '480p': '-ql',  # Low quality (854x480)
            '720p': '-qm',  # Medium quality (1280x720)
            '1080p': '-qh', # High quality (1920x1080)
            '4k': '-qk'     # 4K quality (3840x2160)
        }

        quality_flag = quality_flags.get(quality, '-ql')

        logger.info("Using quality: %s (%s), mode: %s", quality, quality_flag, mode)

        # Orientation: Manim defaults to landscape. For portrait, force a tall resolution via CLI.
        orientation_flags = []
        if mode == 'portrait':
            portrait_res = {
                '480p': (480, 854),
                '720p': (720, 1280),
                '1080p': (1080, 1920),
                '4k': (2160, 3840),
            }
            width, height = portrait_res.get(quality, (720, 1280))
            orientation_flags.extend(["-r", f"{width},{height}"])

        # Run Manim to render the scene
        cmd = [
            "manim",
            quality_flag,  # Dynamic quality flag
            "--media_dir", media_dir,
            "--disable_caching",
            *orientation_flags,
            code_file,
            "GeneratedScene"
        ]

        logger.info("Running command: %s", ' '.join(cmd))

        # Adjust timeout based on quality
        timeout_map = {
            '480p': 180,
            '720p': 300,
            '1080p': 420,
            '4k': 600
        }

        timeout = timeout_map.get(quality, 180)
        timeout_override = os.environ.get('MANIM_RENDER_TIMEOUT_SECONDS')
        if timeout_override:
            try:
                timeout = int(timeout_override)
            except ValueError:
                logger.warning("Invalid MANIM_RENDER_TIMEOUT_SECONDS: %s", timeout_override)

        # Execute Manim with quality-based timeout
        result = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout,
            cwd=output_dir
        )

        logger.info("Manim stdout: %s", result.stdout)

        if result.returncode != 0:
            logger.error("Manim stderr: %s", result.stderr)
            raise Exception(f"Manim rendering failed: {result.stderr}")

        # Find the generated video file
        video_path = find_video_file(media_dir)

        if not video_path:
            raise Exception("Could not find generated video file")

        logger.info("Video generated at: %s", video_path)
        return video_path

    except subprocess.TimeoutExpired:
        logger.error("Manim rendering timed out after %s seconds for quality %s", timeout, quality)
        raise Exception(f"Video rendering timed out. Quality {quality} exceeded {timeout}s limit.")

    except Exception as e:
        logger.error("Error executing Manim: %s", str(e))
        raise


def find_video_file(media_dir: str) -> str:
    """
    Find the generated MP4 file in Manim's output directory

    Args:
        media_dir: Base media directory

    Returns:
        Path to MP4 file or None
    """
    for root, _, files in os.walk(media_dir):
        for file in files:
            if file.endswith('.mp4'):
                return os.path.join(root, file)

    return None
