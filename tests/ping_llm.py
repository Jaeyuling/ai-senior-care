"""/api/llm 이 실제 OpenRouter 에 연결되는지 확인하는 핑 스크립트.

server.py 를 거치지 않고, server.py 의 llm() 과 같은 방식으로 호출합니다.
  - openai SDK, base_url=https://openrouter.ai/api/v1
  - 모델: .env 의 APP_MODEL
  - kind A, max_tokens 60, response_format json_object, timeout 8s
  - 입력은 아주 짧게 1번만 보냅니다.

실행: python tests/ping_llm.py
"""

import json
import os
import sys
from pathlib import Path

from dotenv import load_dotenv
from openai import OpenAI, APIStatusError, APITimeoutError

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

API_KEY = os.getenv("OPENROUTER_API_KEY")
MODEL = os.getenv("APP_MODEL")
if not API_KEY or not MODEL:
    sys.exit("OPENROUTER_API_KEY 또는 APP_MODEL 이 .env 에 없습니다.")

SYSTEM = '한국어 존댓말로 답하세요. JSON 으로만 답하세요: {"r": "답변"}'
USER = "안녕하세요"

client = OpenAI(base_url="https://openrouter.ai/api/v1", api_key=API_KEY, timeout=8)

print(f"model: {MODEL}")
print(f"input: {USER}")
try:
    r = client.chat.completions.create(
        model=MODEL,
        max_tokens=60,
        response_format={"type": "json_object"},
        messages=[{"role": "system", "content": SYSTEM},
                  {"role": "user", "content": USER}],
    )
except APITimeoutError:
    sys.exit("실패: timeout (8초 안에 응답 없음)")
except APIStatusError as e:
    sys.exit(f"실패: HTTP {e.status_code} - {e.message}")
except Exception as e:
    sys.exit(f"실패: {type(e).__name__} - {e}")

text = r.choices[0].message.content
u = r.usage
print(f"text: {text}")
print(f"tokens: in={u.prompt_tokens if u else 0} out={u.completion_tokens if u else 0}")
try:
    print(f"parsed: {json.dumps(json.loads(text), ensure_ascii=False)}")
except (TypeError, ValueError):
    print("parsed: JSON 파싱 실패 (원문은 위 text 참고)")
