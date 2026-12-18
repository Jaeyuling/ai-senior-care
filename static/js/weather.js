// 날씨 · 우산 안내 (docs/05, 계약: docs/contracts.md 2장 weather.js)
// today = /api/today 응답. 누락·잘못된 값은 모두 "없음"으로 보고 오류 없이 넘어갑니다.

const MAX_LINES = 2;
const GO_OUT_RAIN = "비 온대요, 우산 챙기셨죠?";
const DEFAULT_LINE = "오늘 날씨 괜찮아요.";

function num(v) {
  const n = typeof v === "number" ? v : (typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
  return Number.isFinite(n) ? n : null;
}

// 0~23 시 → "오후 3시". 범위 밖이면 null
function hourPhrase(h) {
  const hour = num(h);
  if (hour === null || hour < 0 || hour > 23) return null;
  const period = hour < 12 ? "오전" : "오후";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${period} ${h12}시`;
}

const UMBRELLA_VALUES = ["yes", "maybe", "no"];
const MISSING_LINE = "오늘 날씨 정보를 확인하지 못했어요.";

export function weatherLines(today) {
  const w = (today && typeof today === "object" && today.weather && typeof today.weather === "object") ? today.weather : {};
  const air = (today && typeof today.air === "object" && today.air) ? today.air : {};

  // 날씨 데이터가 하나도 없으면(객체 없음 · 알 수 있는 값 없음) 안내 문장만 보냅니다.
  const hasAny = UMBRELLA_VALUES.includes(w.umbrella) || typeof w.rainNow === "boolean" ||
    typeof w.snow === "boolean" || typeof w.sky === "string" || num(w.tmin) !== null || num(w.tmax) !== null;
  if (!hasAny) {
    return {
      lines: [MISSING_LINE],
      icon: "cloud",
      goOutLine: null,
      ctx: { rain: false, snow: false, clear: false },
    };
  }

  const umbrella = UMBRELLA_VALUES.includes(w.umbrella) ? w.umbrella : "no";
  const rainNow = w.rainNow === true;
  const snow = w.snow === true;
  const sky = typeof w.sky === "string" ? w.sky : null;
  const tmin = num(w.tmin);
  const tmax = num(w.tmax);
  const grade = num(air.grade);
  const when = hourPhrase(w.rainFrom);

  const rain = rainNow || umbrella === "yes";
  const maybeRain = false;   // 강수확률 60% 미만("maybe")이면 비 얘기 금지

  // 우선순위 순서대로 후보를 모은 뒤 앞에서 최대 2개만 씁니다.
  const candidates = [];

  // 1. 지금 비가 오는 중
  if (rainNow) {
    candidates.push({ icon: "umbrella", text: "지금 비가 오고 있어요. 나가실 땐 우산 꼭 챙기시고, 바닥이 미끄러우니 천천히 걸으세요." });
  // 2. 오늘 비 예보
  } else if (umbrella === "yes") {
    const start = when ? `${when}쯤부터 ` : "";
    candidates.push({ icon: "umbrella", text: `오늘 ${start}비가 온대요. 나가실 때 우산 꼭 챙기세요.` });
  // 3. 비 올 수도 있음
  } else if (maybeRain) {
    const start = when ? `${when}쯤 ` : "오늘 ";   // 시각을 모르면 지어내지 않음
    candidates.push({ icon: "umbrella-small", text: `${start}비가 올 수도 있대요. 작은 우산 하나 챙기시면 좋겠어요.` });
  }

  // 4. 눈
  if (snow) {
    candidates.push({ icon: "snow", text: "눈이 온대요. 길이 미끄러우니 굽 낮은 신발 신고 천천히 다니세요." });
  }

  // 5. 실제 기온 (숫자를 그대로 말해서 정확하게) + 추위·더위 조언
  const deg = v => (v < 0 ? `영하 ${-v}도` : `${v}도`);
  const SKY = { clear: "하늘은 맑고", cloudy: "구름이 좀 있고", overcast: "하늘은 흐리고" };
  if (tmin !== null || tmax !== null) {
    const skyPart = !rain && !snow && !maybeRain && SKY[sky] ? SKY[sky] + " " : "";
    const range = tmin !== null && tmax !== null ? `${deg(tmin)}에서 ${deg(tmax)} 사이예요` : `${deg(tmin ?? tmax)} 정도예요`;
    let tip = "";
    if (tmin !== null && tmin <= -5) tip = " 많이 추우니까 따뜻하게 입으세요.";
    else if (tmax !== null && tmax >= 33) tip = " 많이 더우니까 물 자주 드세요.";
    candidates.push({ icon: tmin !== null && tmin <= -5 ? "cold" : tmax !== null && tmax >= 33 ? "hot" : (sky === "clear" ? "sun" : "cloud"), text: `오늘 ${skyPart}기온은 ${range}.${tip}` });
  }

  // 6. 미세먼지 나쁨 이상 (1 좋음 · 2 보통 · 3 나쁨 · 4 매우나쁨)
  if (grade !== null && grade >= 3) {
    candidates.push({ icon: "mask", text: "오늘은 미세먼지가 많아요. 나가실 땐 마스크 챙기세요." });
  }

  let picked = candidates.slice(0, MAX_LINES);
  if (picked.length === 0) {
    picked = [{ icon: "sun", text: sky === "clear" ? "오늘은 하늘이 맑아요." : DEFAULT_LINE }];
  }

  const ctx = {
    rain,
    snow,
    clear: !rain && !snow && !maybeRain,
  };

  return {
    lines: picked.map(p => p.text),
    icon: picked[0].icon,
    goOutLine: rain ? GO_OUT_RAIN : null,
    ctx,
  };
}
