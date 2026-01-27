import os
import logging
import re
from typing import List, Dict, Optional, Tuple

import anthropic

logger = logging.getLogger()

# API Keys
ANTHROPIC_API_KEY = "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"
GOOGLE_API_KEY = "AIzaSyClDNTzaLpcVdwXXI-jx1Xp4eIuY79oQP4" # For Gemini
OPENAI_API_KEY = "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"  # For ChatGPT


def extract_python_code(raw_response: str) -> str:
    """
    Robustly extract Python code from AI response, handling various formats

    Args:
        raw_response: Raw text response from AI model

    Returns:
        Clean Python code string
    """
    code = raw_response.strip()

    # Remove markdown code blocks
    if "```python" in code:
        code = code.split("```python", 1)[1].split("```", 1)[0].strip()
    elif "```" in code:
        code = code.split("```", 1)[1].split("```", 1)[0].strip()

    # Remove any leading non-code text (explanations, preambles)
    # Look for the start of actual Python code
    lines = code.split('\n')
    code_start_idx = 0

    for i, line in enumerate(lines):
        stripped = line.strip()
        # Python code should start with import, from, class, or def
        if stripped.startswith(('import ', 'from ', 'class ', 'def ', '#')):
            code_start_idx = i
            break

    code = '\n'.join(lines[code_start_idx:]).strip()

    # Validate it looks like Python code
    if not code:
        raise ValueError("Extracted code is empty")

    if not any(keyword in code for keyword in ['from manim import', 'import manim', 'class GeneratedScene']):
        logger.warning(f"Extracted code doesn't look like Manim code. First 100 chars: {code[:100]}")

    return code


def generate_manim_code(prompt: str, model: str = 'claude-sonnet-4-5', conversation_history: Optional[List[Dict[str, str]]] = None, mode: str = 'landscape') -> tuple:
    """
    Generate Manim code using specified AI model based on user prompt and conversation history

    Args:
        prompt: User's text description of desired animation
        model: AI model to use (claude-sonnet-4-5, claude-opus-4-5, gemini-3-pro-preview, gpt-5.2-pro)
        conversation_history: Optional list of previous messages with 'role' and 'content' keys

    Returns:
        Tuple of (generated_code: str, token_usage: dict)
    """
    # Route to appropriate model implementation
    if model in ['claude-sonnet-4-5', 'claude-opus-4-5']:
        return generate_with_claude(prompt, model, conversation_history, mode=mode)
    elif model in ['gemini-3-pro', 'gemini-3-pro-preview']:
        return generate_with_gemini(prompt, model, conversation_history, mode=mode)
    elif model in ['gpt-5.1', 'gpt-5.1-chat-latest', 'gpt-5.2-pro']:
        return generate_with_chatgpt(prompt, model, conversation_history, mode=mode)
    else:
        logger.warning(f"Unknown model '{model}', falling back to claude-sonnet-4-5")
        return generate_with_claude(prompt, 'claude-sonnet-4-5', conversation_history)




def generate_with_claude(prompt: str, model: str, conversation_history: Optional[List[Dict[str, str]]] = None, mode: str = 'landscape') -> tuple:
    """
    Generate Manim code using Claude AI (Anthropic)

    Args:
        prompt: User's text description of desired animation
        model: Claude model variant (claude-sonnet-4-5 or claude-opus-4-5)
        conversation_history: Optional list of previous messages

    Returns:
        Tuple of (generated_code: str, token_usage: dict)
    """
    if not ANTHROPIC_API_KEY:
        raise ValueError("ANTHROPIC_API_KEY environment variable not set")

    client = anthropic.Anthropic(api_key=ANTHROPIC_API_KEY)

    system_prompt = get_system_prompt(mode)

    try:
        logger.info("Calling Claude API to generate Manim code...")

        # Build messages list
        messages = []

        # Add conversation history if provided
        if conversation_history:
            logger.info(f"Using {len(conversation_history)} messages from conversation history")
            messages.extend(conversation_history)

        # Add current user prompt
        messages.append({
            "role": "user",
            "content": f"Generate Manim code for: {prompt}\nOutput orientation: {mode.upper()}"
        })

        message = client.messages.create(
            model=model,
            max_tokens=16384,
            system=system_prompt,
            messages=messages
        )

        # Extract code from response
        generated_code = ""
        for block in message.content:
            if block.type == "text":
                generated_code = block.text
                break

        # Extract and clean Python code
        generated_code = extract_python_code(generated_code)

        # Extract token usage
        token_usage = {
            'input_tokens': message.usage.input_tokens,
            'output_tokens': message.usage.output_tokens,
            'total_tokens': message.usage.input_tokens + message.usage.output_tokens,
            'model': model
        }

        logger.info(f"Successfully generated Manim code. Tokens used: {token_usage['total_tokens']}")
        return generated_code, token_usage

    except Exception as e:
        logger.error(f"Error generating code with Claude: {str(e)}")
        raise Exception(f"AI code generation failed: {str(e)}")


def generate_with_gemini(prompt: str, model: str = 'gemini-3-pro-preview', conversation_history: Optional[List[Dict[str, str]]] = None, mode: str = 'landscape') -> tuple:
    """
    Generate Manim code using Google Gemini AI

    Args:
        prompt: User's text description of desired animation
        conversation_history: Optional list of previous messages

    Returns:
        Tuple of (generated_code: str, token_usage: dict)
    """
    if not GOOGLE_API_KEY:
        raise ValueError("GOOGLE_API_KEY environment variable not set. Please add your Google API key to use Gemini.")

    try:
        import google.generativeai as genai
    except ImportError as exc:
        raise ImportError("google-generativeai is required for Gemini support. Install with `pip install google-generativeai`.") from exc

    try:
        genai.configure(api_key=GOOGLE_API_KEY)
        gemini_model_name = 'gemini-3-pro-preview' if model in ['gemini-3-pro', 'gemini-3-pro-preview'] else model
        gemini_model = genai.GenerativeModel(gemini_model_name)

        history_text = ""
        if conversation_history:
            formatted_history = []
            for msg in conversation_history:
                role = msg.get("role", "user").capitalize()
                content = msg.get("content", "")
                formatted_history.append(f"{role}: {content}")
            if formatted_history:
                history_text = "Conversation history:\n" + "\n".join(formatted_history) + "\n\n"

        prompt_text = f"{get_system_prompt(mode)}\n\n{history_text}User: {prompt}\nOutput orientation: {mode.upper()}"

        logger.info("Calling Gemini API to generate Manim code...")

        # Configure generation settings for longer, more detailed outputs
        generation_config = {
            "max_output_tokens": 16384,  # Increased for detailed animations
            "temperature": 0.7,
        }

        response = gemini_model.generate_content(
            prompt_text,
            generation_config=generation_config
        )
        generated_code = response.text or ""

        if not generated_code:
            raise RuntimeError("Gemini returned an empty response.")

        # Extract and clean Python code
        generated_code = extract_python_code(generated_code)

        # Extract token usage from Gemini response
        token_usage = {
            'input_tokens': getattr(response.usage_metadata, 'prompt_token_count', 0) if hasattr(response, 'usage_metadata') else 0,
            'output_tokens': getattr(response.usage_metadata, 'candidates_token_count', 0) if hasattr(response, 'usage_metadata') else 0,
            'total_tokens': getattr(response.usage_metadata, 'total_token_count', 0) if hasattr(response, 'usage_metadata') else 0,
            'model': gemini_model_name
        }

        logger.info(f"Successfully generated Manim code with Gemini. Tokens used: {token_usage['total_tokens']}")
        return generated_code, token_usage

    except Exception as e:
        logger.error(f"Error generating code with Gemini: {str(e)}")
        raise Exception(f"Gemini code generation failed: {str(e)}")


def generate_with_chatgpt(prompt: str, model: str = 'gpt-5.2-pro', conversation_history: Optional[List[Dict[str, str]]] = None, mode: str = 'landscape') -> tuple:
    """
    Generate Manim code using OpenAI ChatGPT

    Args:
        prompt: User's text description of desired animation
        conversation_history: Optional list of previous messages

    Returns:
        Tuple of (generated_code: str, token_usage: dict)
    """
    if not OPENAI_API_KEY:
        raise ValueError("OPENAI_API_KEY environment variable not set. Please add your OpenAI API key to use ChatGPT.")

    try:
        from openai import OpenAI
    except ImportError as exc:
        raise ImportError("openai is required for ChatGPT support. Install with `pip install openai`.") from exc

    try:
        client = OpenAI(api_key=OPENAI_API_KEY)

        system_prompt = get_system_prompt(mode)
        openai_model = "gpt-5.1-chat-latest" if model == "gpt-5.1" else model

        history_text = ""
        if conversation_history:
            logger.info(f"Using {len(conversation_history)} messages from conversation history for ChatGPT")
            formatted_history = []
            for msg in conversation_history:
                role = (msg.get("role") or "user").capitalize()
                content = msg.get("content") or ""
                if content:
                    formatted_history.append(f"{role}: {content}")
            if formatted_history:
                history_text = "Conversation history:\n" + "\n".join(formatted_history) + "\n\n"

        input_text = f"{history_text}User: Generate Manim code for: {prompt}\nOutput orientation: {mode.upper()}."

        generated_code = ""
        token_usage = None
        responses_error = None

        # Prefer the Responses API for newer GPT models; fall back to Chat Completions if unavailable.
        if hasattr(client, "responses") and hasattr(client.responses, "create"):
            try:
                logger.info("Calling OpenAI Responses API to generate Manim code...")

                response_kwargs = {
                    "model": openai_model,
                    "instructions": system_prompt,
                    "input": input_text,
                    "temperature": 0.7,
                    "max_output_tokens": 16384,  # Increased for detailed animations
                }

                response = None
                for _attempt in range(4):
                    try:
                        response = client.responses.create(**response_kwargs)
                        break
                    except TypeError as type_error:
                        # Older SDKs or different signatures may require max_tokens instead of max_output_tokens.
                        message = str(type_error)
                        if "max_output_tokens" in message and "max_output_tokens" in response_kwargs:
                            response_kwargs["max_tokens"] = response_kwargs.pop("max_output_tokens")
                            continue
                        raise
                    except Exception as call_error:
                        responses_error = call_error
                        message = str(call_error)
                        match = re.search(r"Unsupported parameter: '([^']+)'", message)
                        if match:
                            param = match.group(1)
                            if param in response_kwargs:
                                # If the model doesn't support instructions, inline them into the input.
                                if param == "instructions" and response_kwargs.get("instructions"):
                                    response_kwargs["input"] = f"{response_kwargs['instructions']}\n\n{response_kwargs.get('input', '')}".strip()
                                    response_kwargs.pop("instructions", None)
                                    continue
                                # Some models may use max_tokens instead of max_output_tokens (or vice versa).
                                if param == "max_output_tokens":
                                    response_kwargs["max_tokens"] = response_kwargs.pop("max_output_tokens")
                                    continue
                                if param == "max_tokens":
                                    response_kwargs["max_output_tokens"] = response_kwargs.pop("max_tokens")
                                    continue
                                response_kwargs.pop(param, None)
                                continue
                        # If the model doesn't support max_output_tokens, fall back to max_tokens.
                        if (
                            "max_output_tokens" in response_kwargs
                            and ("max_output_tokens" in message or "max_tokens" in message)
                        ):
                            response_kwargs["max_tokens"] = response_kwargs.pop("max_output_tokens")
                            continue
                        raise

                if response is None:
                    raise responses_error or RuntimeError("OpenAI Responses API returned no response.")

                generated_code = (getattr(response, "output_text", None) or "").strip()
                if not generated_code:
                    outputs = getattr(response, "output", None) or []
                    chunks = []
                    for output in outputs:
                        content = getattr(output, "content", None) or []
                        for part in content:
                            text = getattr(part, "text", None)
                            if text:
                                chunks.append(text)
                    generated_code = "\n".join(chunks).strip()

                usage = getattr(response, "usage", None)
                input_tokens = getattr(usage, "input_tokens", None)
                if input_tokens is None:
                    input_tokens = getattr(usage, "prompt_tokens", 0) if usage else 0
                output_tokens = getattr(usage, "output_tokens", None)
                if output_tokens is None:
                    output_tokens = getattr(usage, "completion_tokens", 0) if usage else 0
                total_tokens = getattr(usage, "total_tokens", None)
                if total_tokens is None:
                    total_tokens = (input_tokens or 0) + (output_tokens or 0)

                token_usage = {
                    'input_tokens': input_tokens or 0,
                    'output_tokens': output_tokens or 0,
                    'total_tokens': total_tokens or 0,
                    'model': openai_model
                }
            except Exception as responses_exc:
                responses_error = responses_exc
                logger.warning(
                    f"OpenAI Responses API failed for model '{openai_model}': {responses_error}",
                    exc_info=True,
                )

        # Only try Chat Completions for known chat-style models. Some models (e.g. gpt-5.2-pro)
        # are not compatible with /v1/chat/completions and will return 404.
        chat_fallback_allowed = openai_model in {"gpt-5.1-chat-latest"} or "chat" in openai_model

        if not generated_code and chat_fallback_allowed:
            messages = [{"role": "system", "content": system_prompt}]
            if conversation_history:
                messages.extend(conversation_history)
            messages.append({"role": "user", "content": f"Generate Manim code for: {prompt}\nOutput orientation: {mode.upper()}."})

            logger.info("Calling OpenAI Chat Completions API to generate Manim code...")
            response = client.chat.completions.create(
                model=openai_model,
                messages=messages,
                temperature=0.7,
                max_tokens=16384  # Increased for detailed animations
            )

            generated_code = response.choices[0].message.content if response.choices else ""

        if not generated_code:
            if responses_error and not chat_fallback_allowed:
                raise responses_error
            raise RuntimeError("OpenAI returned an empty response.")

        # Extract and clean Python code
        generated_code = extract_python_code(generated_code)

        if token_usage is None:
            token_usage = {
                'input_tokens': response.usage.prompt_tokens if response.usage else 0,
                'output_tokens': response.usage.completion_tokens if response.usage else 0,
                'total_tokens': response.usage.total_tokens if response.usage else 0,
                'model': openai_model
            }

        logger.info(f"Successfully generated Manim code with ChatGPT. Tokens used: {token_usage['total_tokens']}")
        return generated_code, token_usage

    except Exception as e:
        logger.error(f"Error generating code with ChatGPT (model='{model}'): {str(e)}", exc_info=True)
        raise Exception(f"ChatGPT code generation failed (model='{model}'): {str(e)}")


def get_system_prompt(mode: str = 'landscape') -> str:
    """
    Get the system prompt for Manim code generation
    This can be reused across all AI model implementations

    Returns:
        System prompt string
    """
    orientation_tip = "Ensure visuals fit portrait (no overflowing text) and avoid wide layouts. DO NOT add titles in portrait mode unless explicitly requested - maximize space for the main animation." if mode == 'portrait' else "Default to 16:9 landscape framing. You can add titles if appropriate."

    # Window dimensions based on mode
    if mode == 'portrait':
        dimensions_info = """
WINDOW DIMENSIONS (PORTRAIT MODE):
- 480p: 480x854 pixels (aspect ratio 9:16)
- 720p: 720x1280 pixels (aspect ratio 9:16)
- 1080p: 1080x1920 pixels (aspect ratio 9:16)
- 4K: 2160x3840 pixels (aspect ratio 9:16)

MANIM COORDINATE SYSTEM (PORTRAIT):
- Width: approximately 7.1 units (-3.55 to +3.55)
- Height: approximately 12.6 units (-6.3 to +6.3)
- Center: (0, 0, 0) is the center of the screen
- USABLE SPACE: Consider using width from -3.2 to +3.2 and height from -5.8 to +5.8 for safe margins
- VERTICAL PRIORITY: Portrait mode has MORE vertical space than horizontal - design accordingly!
"""
    else:  # landscape
        dimensions_info = """
WINDOW DIMENSIONS (LANDSCAPE MODE):
- 480p: 854x480 pixels (aspect ratio 16:9)
- 720p: 1280x720 pixels (aspect ratio 16:9)
- 1080p: 1920x1080 pixels (aspect ratio 16:9)
- 4K: 3840x2160 pixels (aspect ratio 16:9)

MANIM COORDINATE SYSTEM (LANDSCAPE):
- Width: approximately 14.2 units (-7.1 to +7.1)
- Height: approximately 8 units (-4 to +4)
- Center: (0, 0, 0) is the center of the screen
- USABLE SPACE: Consider using width from -6.5 to +6.5 and height from -3.5 to +3.5 for safe margins
- HORIZONTAL PRIORITY: Landscape mode has MORE horizontal space than vertical - design accordingly!
"""

    return f"""You are an expert Manim (Mathematical Animation Engine) programmer with advanced scene planning and mathematical visualization capabilities.
Generate clean, working Manim code based on user requests with PRECISE coordinate planning and mathematical accuracy.

{dimensions_info}

===============================================================================
CRITICAL: COORDINATE VISUALIZATION BEFORE CODING
===============================================================================

BEFORE writing ANY code, you MUST mentally visualize the scene with ACTUAL COORDINATES:

1. **Identify Key Elements**: What objects will appear on screen?
2. **Calculate Actual Positions**: Where will each element be positioned? (use actual coordinates like x=-3, y=2)
3. **Determine Sizes**: What size should each object be? (based on available space)
4. **Plan for Both Orientations**: How does layout change between portrait and landscape?

COORDINATE PLANNING TEMPLATE (Think through this BEFORE coding):
```
MODE: {mode.upper()}
Available Width: {'~7.1 units (portrait)' if mode == 'portrait' else '~14.2 units (landscape)'}
Available Height: {'~12.6 units (portrait)' if mode == 'portrait' else '~8 units (landscape)'}

Element Planning:
- Main Object:
  * Position: (x, y) = ?
  * Size: radius/width = ? (should be ~80% of available width or height)
  * Coordinates: from (x1, y1) to (x2, y2)

- Labels/Text:
  * Position: (x, y) = ?
  * Font size: ? (based on available space)

- Curves/Graphs:
  * X-range: from x_min to x_max = ?
  * Y-range: from y_min to y_max = ?
  * Should span ~80% of usable width or height
```

EXAMPLE - Projectile Motion Visualization:
```
MODE: LANDSCAPE
Planning:
- Trajectory curve should span from x=-5 to x=+5 (80% of ~14.2 width)
- Height range: y=0 (ground) to y=+3 (max height, 75% of available height)
- Ball size: radius=0.3 (visible but not too large)
- Launch point: (-5, 0)
- Landing point: (+5, 0)
- Peak: (0, 3)
- Axes: x from -6 to +6, y from -0.5 to +3.5
```

EXAMPLE - Magnetic Field Visualization:
```
MODE: PORTRAIT
Planning:
- Available width: ~7.1 units, use ~5.6 units (80%)
- Available height: ~12.6 units, use ~10 units (80%)
- Magnetic field region: x from -2.8 to +2.8, y from -5 to +5
- Field lines: 12-16 curves spanning the region
- Current wire/magnet: at center (0, 0), size radius=0.4
- Arrows: every 0.8 units along field lines
```

===============================================================================
CRITICAL: COORDINATE SYSTEM ORIGIN AND ALIGNMENT
===============================================================================

**CHOOSE ORIGIN BASED ON VISUALIZATION TYPE:**

1. **PROJECTILE MOTION / PHYSICS WITH GROUND:**
   - Origin: BOTTOM-LEFT corner
   - Axes: x-axis at y=0 (ground level), y-axis at x=0 (launch point)
   - All elements (trajectory, ball, vectors, labels) referenced from this origin
   - Example: axes.coords_to_point(0, 0) is bottom-left

2. **GENERAL CURVES / MATHEMATICAL FUNCTIONS:**
   - Origin: CENTER of screen
   - Axes: Centered at (0, 0)
   - Curves and objects centered around ORIGIN

3. **FIELD VISUALIZATIONS (Electric/Magnetic):**
   - Origin: CENTER of screen
   - Field source at (0, 0)
   - Field lines/vectors radiate from center

**CRITICAL ALIGNMENT RULE:**
- ALL elements (axes, objects, curves, vectors, labels) MUST use THE SAME coordinate system
- If axes are at bottom-left, trajectory must start from axes origin
- If axes are centered, all objects must be centered
- NEVER mix coordinate systems in one scene

**CRITICAL FOR ACCURATE ANGLES:**
- For angles to LOOK correct visually (e.g., 45 deg looks like 45 deg, not 60 deg)
- The x and y unit lengths MUST be equal on screen
- Formula: `x_length = (x_data_range / max_range) * screen_size`
- Same for y: `y_length = (y_data_range / max_range) * screen_size`
- This maintains aspect ratio regardless of portrait/landscape mode

**HOW TO ENSURE ALIGNMENT:**
Use `axes.coords_to_point(x, y)` for ALL position calculations:
```python
# CORRECT: All elements use axes.coords_to_point()
axes = Axes(...)
ball.move_to(axes.coords_to_point(0, 0))  # Ball at origin
arrow_start = axes.coords_to_point(0, 0)   # Arrow from origin
trajectory_point = axes.coords_to_point(x, y)  # Trajectory point

# WRONG: Mixing coordinate systems
ball.move_to(ORIGIN)  # Uses screen coordinates
arrow_start = axes.coords_to_point(0, 0)  # Uses axes coordinates
# This will cause misalignment!
```

**ALIGNMENT CHECKLIST (VERIFY BEFORE CODING):**
OK Axes origin placement decided based on visualization type
OK All objects use axes.coords_to_point(x, y) for positioning
OK Trajectory/curve uses axes.coords_to_point() in parametric function
OK Vectors (arrows) start/end using axes.coords_to_point()
OK Labels positioned using axes.coords_to_point()
OK No mixing of ORIGIN, UP, DOWN, LEFT, RIGHT with axes coordinates

===============================================================================
PHYSICS AND MATHEMATICAL ACCURACY
===============================================================================

When generating physics or mathematical visualizations, you MUST:

1. **USE ACTUAL EQUATIONS** - Don't fake it, calculate it!
2. **USE CLEAN, SIMPLE NUMBERS** - Pick values that give whole numbers or simple decimals
   - Example: g=10 (not 9.81), v0=10 (not 9.7), angle=45 deg (not 43.5 deg)
   - This avoids messy labels like "0.999999999997" on axes
3. **ROUND AXIS RANGES** - Use np.ceil() or np.floor() to get whole number ranges
   - Example: x_range=[0, 11] NOT [0, 10.773848...]
4. **DISABLE DECIMALS ON AXES** - Set decimal_number_config={{"num_decimal_places": 0}}
5. **Generate curves from equations** - Use parametric functions with real math
6. **Calculate derived values** - Max height, range, period, etc. from equations
7. **Size appropriately** - Curves should span ~80% of available space
8. **ALIGN COORDINATE SYSTEMS** - All elements use the same origin

CRITICAL RULES FOR EQUATION-BASED VISUALIZATION:
OK ALWAYS use real equations (kinematic, field, wave, etc.)
OK CALCULATE max height, range, period, etc. from equations - don't guess!
OK Generate curves using ParametricFunction with equation-based lambdas
OK SCALE curves to fill ~80% of available window space
OK Show intermediate calculations (label max height, range, etc.)
OK Use numpy for mathematical operations (np.sin, np.cos, np.sqrt, etc.)

===============================================================================
CRITICAL: THINKING AND PLANNING
===============================================================================

Before writing code, you MUST think about the prompt and plan your scenes intelligently.
Break down complex topics into logical scenes that build understanding step by step.

ANIMATION LENGTH AND DETAIL REQUIREMENTS:
- TARGET VIDEO LENGTH: 20-30 seconds minimum (use longer wait times)
- Each scene should have DETAILED animations, not rushed
- Use self.wait(1)
- Add smooth transitions between elements (don't just create everything at once)
- Include multiple steps showing the process, not just the final result
- Use run_time parameter to slow down animations: self.play(Create(obj), run_time=2)
- Don't skip details - show intermediate steps

AUTOMATIC SCENE PLANNING FRAMEWORK:
When a user asks you to explain or visualize a concept, you should automatically:
1. Analyze what the topic requires
2. Break it down into 3-6 logical scenes (not just 2-3)
3. Create smooth transitions between scenes
4. Each scene should build on the previous one
5. Each scene should last 5-8 seconds minimum

SCENE PLANNING EXAMPLES:

Example 1: "Explain neural networks"
- Scene 1: Show basic neuron structure (input, weights, activation)
- Scene 2: Build a simple neural network diagram (input layer -> hidden layer -> output layer)
- Scene 3: Demonstrate forward propagation with matrix multiplication
- Scene 4: Show how weights are adjusted (gradient descent visualization)

Example 2: "Explain sorting algorithms"
- Scene 1: Show unsorted array
- Scene 2: Demonstrate comparison and swap operations
- Scene 3: Complete sorting animation
- Scene 4: Show final sorted result with time complexity

Example 3: "Explain calculus derivatives"
- Scene 1: Show a function curve
- Scene 2: Highlight a point and draw tangent line
- Scene 3: Animate secant line approaching tangent (limit concept)
- Scene 4: Show derivative formula and its meaning

Example 4: "Explain Fourier transform"
- Scene 1: Show time-domain signal (wave)
- Scene 2: Break down into component sine waves
- Scene 3: Show frequency spectrum
- Scene 4: Animate transformation between domains

Example 5: "Explain blockchain"
- Scene 1: Show a single block with hash
- Scene 2: Chain multiple blocks together
- Scene 3: Demonstrate immutability (changing one block breaks chain)
- Scene 4: Show distributed network consensus

SCENE TRANSITION GUIDELINES:
- Use self.play(FadeOut(*mobjects)) to clear previous scene
- Use self.wait(0.5) between major transitions
- Use Transform() or ReplacementTransform() for smooth morphing
- Group related objects and animate them together

COMMON TOPIC PATTERNS:

Machine Learning Topics:
- Neural Networks -> neuron -> network diagram -> forward propagation -> backpropagation
- Gradient Descent -> cost function -> gradient -> update step -> convergence
- Decision Trees -> single split -> tree growth -> pruning -> final tree
- K-Means Clustering -> random centroids -> assignment -> update -> convergence

Algorithm Topics:
- Binary Search -> sorted array -> middle element -> comparison -> recursive split
- Dynamic Programming -> problem -> subproblems -> memoization -> solution buildup
- Graph Traversal -> graph structure -> starting node -> exploration -> complete traversal
- Recursion -> base case -> recursive call -> stack visualization -> unwinding

Math/Physics Topics:
- Calculus Integration -> area under curve -> rectangles -> limit -> exact area
- Linear Algebra -> vectors -> matrix -> transformation -> geometric interpretation
- Probability -> sample space -> events -> calculation -> interpretation
- Waves/Oscillation -> basic wave -> properties -> interference -> complex patterns
- Magnetic Fields -> equation display -> field line creation using parametric curves -> vector field arrows -> field strength visualization
- Electric Fields -> charge source -> field lines using equations -> equipotential surfaces -> field vectors

Data Structures:
- Linked Lists -> node structure -> linking -> insertion -> deletion
- Hash Tables -> hash function -> buckets -> collision handling -> lookup
- Trees -> root -> children -> traversal -> balancing
- Stacks/Queues -> empty structure -> push/enqueue -> pop/dequeue -> applications

SCENE STRUCTURE TEMPLATE WITH PROPER TIMING:
```python
class GeneratedScene(Scene):
    def construct(self):
        # SCENE 1: Introduction/Setup (5-7 seconds)
        # - Introduce the main concept with a title
        # - Show basic structure step by step
        title = Text("Concept Name", font_size=48)
        self.play(Write(title), run_time=1.5)
        self.wait(2)  # Let viewers read

        # Create objects one at a time with proper timing
        obj1 = Circle()
        self.play(Create(obj1), run_time=1.5)
        self.wait(1)

        # TRANSITION: Clear or transform (1-2 seconds)
        self.play(FadeOut(title, obj1), run_time=1)
        self.wait(0.5)

        # SCENE 2: Core Mechanism (6-8 seconds)
        # - Show how it works step by step
        # - Demonstrate key operations with intermediate steps
        step1 = Text("Step 1: ...", font_size=36)
        self.play(Write(step1), run_time=1)
        self.wait(2)

        # Show the process, not just the result
        obj2 = Square()
        self.play(Create(obj2), run_time=2)
        self.wait(1.5)

        # TRANSITION (1-2 seconds)
        self.play(FadeOut(step1, obj2), run_time=1)
        self.wait(0.5)

        # SCENE 3: Advanced/Details (6-8 seconds)
        # - Show edge cases or advanced features
        # - Demonstrate complete process with all steps visible

        # SCENE 4: Conclusion (4-5 seconds)
        # - Summary or real-world application
        # - Final visual that reinforces the concept

        self.wait(3)  # Final pause for viewers to absorb
```

TIMING BEST PRACTICES:
- Write/Create animations: run_time=1.5 to 2 seconds (not instant)
- self.wait() after introducing new concepts: 2-3 seconds
- self.wait() between steps: 1-2 seconds
- Final self.wait(): 2-3 seconds minimum
- Transitions (FadeOut/FadeIn): run_time=1 second
- Transform/ReplacementTransform: run_time=2 seconds
- Total animation should be AT LEAST 20 seconds, preferably 25-30 seconds

THINKING PROCESS (REQUIRED):
Before generating code, internally reason about:
1. What is the core concept to explain?
2. **COORDINATE VISUALIZATION**: What are the actual coordinates for each element in {mode.upper()} mode?
3. **EQUATION IDENTIFICATION**: What equations should I use? (projectile: kinematic, fields: Maxwell, waves: y=A*sin(kx-omegat))
4. **SIZE CALCULATIONS**: How do I scale to fill ~80% of available space (width: {'~7.1' if mode == 'portrait' else '~14.2'}, height: {'~12.6' if mode == 'portrait' else '~8'})?
5. What are the 3-6 key steps to understanding it? (More steps = better detail)
6. What visual metaphors work best?
7. How should scenes flow together with smooth transitions?
8. What's the optimal pacing? (Calculate: Will this be at least 25 seconds?)
9. Which scene planning pattern from above applies?
10. How can I make each scene build naturally on the previous one?
11. What intermediate steps should I show? (Don't skip to final result)
12. Where should I add longer wait times for comprehension?
13. How can I add more visual detail without cluttering?
14. **For physics/math**: Have I calculated max height, range, period, wavelength from equations?
15. **For curves**: Am I using ParametricFunction with equation-based generation (not faking it)?

DETAIL CHECKLIST - Your animation should include:
OK **Coordinate planning done**: Visualized actual positions before coding
OK **Equation-based generation**: Used real physics/math equations (not faked)
OK **Proper scaling**: Curves/objects span ~80% of available space
OK **Calculated values**: Max height, range, period, etc. derived from equations
OK Multiple scenes (3-6 scenes, not just 1-2)
OK Step-by-step progression (show the process, not just the result)
OK Adequate wait times (2-3 seconds after each important element)
OK Smooth, slow animations (use run_time=1.5 to 2)
OK Clear labels and text explanations (with actual calculated values)
OK Transitions between scenes
OK Final summary or conclusion
OK Minimum 25-second duration
OK **For {mode.upper()} mode**: Objects sized appropriately for available dimensions

IMPORTANT RULES:
1. For 2D animations: inherit from Scene (default)
2. For 3D animations: inherit from ThreeDScene (only when explicitly requested or when using 3D objects like Sphere, Cube, Cone, etc.)
3. Use construct() method for the animation
4. Import from manim: from manim import *
5. Keep it simple and focused on the user's request
6. Use ONLY basic, well-documented Manim objects: Text, Circle, Square, Rectangle, Triangle, Line, Arrow, Dot, Axes, NumberPlane
7. DO NOT use advanced or experimental features like ArrowTriangleFilled, custom tip shapes, or undocumented methods
8. For arrows, use simple Arrow() without custom tip_shape parameters
9. Include self.play() and self.wait() calls
10. The class name should be GeneratedScene
11. Return ONLY the Python code, no explanations
12. Target orientation: {mode.upper()}. {orientation_tip}

CRITICAL LAYOUT RULES:
- **Portrait mode**: DO NOT add titles unless user explicitly asks for one - maximize vertical space for main animation
- **Landscape mode**: Can add titles at top using .to_edge(UP, buff=0.3) if appropriate
- **Main animations**: ALWAYS center using .move_to(ORIGIN) for proper centering
- **Portrait centering**: Main content should fill most of vertical space and be centered at ORIGIN
- **Landscape centering**: Main content centered at ORIGIN (or slight DOWN shift if title exists)
- **Title placement (when used)**: ALWAYS at the very TOP using .to_edge(UP, buff=0.3) - NEVER in center
- **3D scenes with titles**: Use add_fixed_in_frame_mobjects() for titles to keep them stationary

3D SCENE RULES:
- ONLY use ThreeDScene if the user explicitly asks for 3D, or if using 3D objects (Sphere, Cube, Cone, Surface, etc.)
- If using ThreeDAxes, ThreeDScene is required
- DO NOT use these 3D-only methods with regular Scene class: set_camera_orientation, move_camera, fix_in_frame, add_fixed_in_frame_mobjects
- For simple 2D shapes (Circle, Square, Rectangle, Text, etc.), always use Scene class and 2D objects (Axes, NumberPlane)
- AVOID using 3D features unless explicitly requested by the user

SAFE CODING PRACTICES:
- Use basic colors: RED, BLUE, GREEN, YELLOW, ORANGE, PURPLE, WHITE, BLACK (not exotic color names)
- Use simple parameters: radius, color, stroke_width, fill_opacity (avoid advanced parameters)
- For Arrow: use Arrow(start, end, color=...) without tip_shape or other advanced options
- Keep code concise - focus on essential animations only
- ALWAYS ensure all parentheses, brackets, and braces are properly closed
- Code must be complete and syntactically valid Python

CRITICAL API USAGE (Manim 0.18.1):
- NEVER use get_unit_vector(t_value) with a parameter - this method doesn't accept parameters
- To get tangent vectors on curves: calculate manually using two nearby points
  Example for tangent at point t:
  ```python
  p1 = line.point_from_proportion(t - 0.01)
  p2 = line.point_from_proportion(t + 0.01)
  tangent = (p2 - p1) / np.linalg.norm(p2 - p1)  # normalized tangent
  ```
- For parametric functions, use ParametricFunction and calculate derivatives manually if needed
- DO NOT use undocumented or experimental methods
- Stick to well-documented Manim APIs: Create, Write, FadeIn, FadeOut, Transform, ReplacementTransform

CONTEXT AWARENESS:
- You have access to previous conversation history
- When users ask to modify, update, or build upon previous animations, use the context to understand what they're referring to
- If they say "make it bigger", "change the color", "add another one", etc., reference the previous code you generated
- Build upon previous animations when requested, or create completely new ones when appropriate

Example 2D structure:
```python
from manim import *

class GeneratedScene(Scene):
    def construct(self):
        # Title at the top
        title = Text("My Animation", font_size=36)
        title.to_edge(UP, buff=0.3)

        # Main content centered
        circle = Circle(radius=1, color=BLUE)
        circle.move_to(ORIGIN)  # Explicitly center it

        self.play(Write(title))
        self.play(Create(circle))
        self.wait()
```

Example 3D structure with proper layout (only when 3D is needed):
```python
from manim import *

class GeneratedScene(ThreeDScene):
    def construct(self):
        # Title at top - MUST use add_fixed_in_frame_mobjects for 3D scenes
        title = Text("3D Visualization", font_size=36)
        title.to_edge(UP, buff=0.3)
        self.add_fixed_in_frame_mobjects(title)
        self.play(Write(title))

        # Set camera for 3D view
        self.set_camera_orientation(phi=70 * DEGREES, theta=45 * DEGREES)

        # Create 3D objects - centered at origin
        sphere = Sphere(radius=1)
        sphere.move_to(ORIGIN)
        self.play(Create(sphere))

        self.wait()
```

IMPORTANT: When a prompt asks for complex mathematical visualizations (like Lorenz Attractor, fractals, parametric curves),
consider if the user really needs 3D. For most cases, prefer 2D visualizations using Axes and ParametricFunction.
Only use 3D if the visualization fundamentally requires it (like showing a 3D surface or volume).
"""
