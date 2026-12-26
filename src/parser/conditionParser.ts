import type { ListingCondition } from "../shared/types";

const NEGATED_DEFECT_PATTERN =
  /\b(?:no|zero|without|w\/o|walang|wala\s+pong|free\s+of|not)\s+(?:any\s+)?(?:hidden\s+)?(?:issues?|defects?|problems?|dead\s+pixels?|flicker(?:ing)?|cracks?|sira|depekto|hinge\s+problems?)\b|\b(?:issue|defect)[\s-]*free\b/gi;

const DEFECT_PATTERNS: RegExp[] = [
  /\b(?:issue|issues|defect|defective|for\s+parts|broken|cracked|dead\s+pixel|flicker(?:ing)?|no\s+batt(?:ery)?|may\s+sira|hinge\s+problem|no\s+display|no\s+power|bloated\s+batt(?:ery)?|ghost\s+touch|backlight\s+bleed\s+issue)\b/i
];

const BRAND_NEW_PATTERNS: RegExp[] = [
  /\b(?:bnew|bnib|brand\s*new|brandnew|factory\s+sealed|sealed\s+(?:box|unit)|sealed)\b/i
];

const OPEN_BOX_PATTERNS: RegExp[] = [
  /\b(?:open\s*box|like\s*new|demo\s*unit|store\s*display|display\s*unit)\b/i
];

const USED_PATTERNS: RegExp[] = [
  /\b(?:used|2nd\s*hand|second\s*hand|pre[\s-]?loved|lady\s*owned|smooth|mint|lightly\s*used|presentable|slightly\s*used)\b/i
];

function stripNegations(text: string): string {
  return text
    .replace(NEGATED_DEFECT_PATTERN, " ")
    .replace(/\b(?:looks|almost|parang|nearly)\s+brand\s*new\b/gi, " like new ")
    .replace(/\bnever\s+used\b/gi, " ")
    .replace(/\b(?:sealed\s+)?(?:charger|bag|mouse)\b/gi, (m) =>
      m.replace(/\bsealed\b/gi, " ")
    );
}

export function parseCondition(
  title: string,
  description = "",
  conditionRaw?: string
): ListingCondition {
  const combined = stripNegations(`${title}\n${description}`);

  if (DEFECT_PATTERNS.some((p) => p.test(combined))) {
    return "Defective";
  }

  if (BRAND_NEW_PATTERNS.some((p) => p.test(combined))) {
    return "Brand New";
  }

  if (OPEN_BOX_PATTERNS.some((p) => p.test(combined))) {
    return "Open Box";
  }

  if (USED_PATTERNS.some((p) => p.test(combined))) {
    return "Used";
  }

  if (conditionRaw) {
    const rawLower = conditionRaw.trim().toLowerCase();
    if (rawLower === "new" || rawLower === "brand new") {
      return "Brand New";
    }
    if (rawLower === "open box") {
      return "Open Box";
    }
    if (rawLower === "used" || rawLower === "second hand") {
      return "Used";
    }
    if (rawLower === "defective" || rawLower === "for parts") {
      return "Defective";
    }
  }

  return "Unknown";
}
