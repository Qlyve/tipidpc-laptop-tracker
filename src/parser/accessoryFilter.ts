export interface AccessoryCheckInput {
  title: string;
  description?: string;
  price_php?: number | null;
  hasCpu?: boolean;
  hasRam?: boolean;
  hasRamOrStorage?: boolean;
  hasLaptopModel?: boolean;
}

export interface AccessoryCheckResult {
  is_laptop_likely: boolean;
  accessory_reason?: string;
}

interface AccessoryRule {
  reason: string;
  pattern: RegExp;
}

const ACCESSORY_RULES: AccessoryRule[] = [
  {
    reason: "Charger / Power adapter",
    pattern:
      /\b(?:laptop\s+)?(?:charger|power\s*adapter|ac\s*adapter|ac\s*brick|power\s*brick|magsafe\s*charger|type[\s-]*c\s*charger)\b/i
  },
  {
    reason: "Laptop bag / sleeve / backpack",
    pattern:
      /\b(?:laptop\s*bag|backpack|laptop\s*sleeve|carrying\s*case|messenger\s*bag|hard\s*shell\s*case|laptop\s*case)\b|\bsleeve\b/i
  },
  {
    reason: "Mouse / Keyboard / Peripheral",
    pattern:
      /\b(?:gaming\s*mouse|wireless\s*mouse|mousepad|mouse\s*pad|\bmouse\b|mechanical\s*keyboard|wireless\s*keyboard|\bkeyboard\b|webcam|stylus(?:\s*pen)?)\b/i
  },
  {
    reason: "Cooling pad / Laptop stand",
    pattern:
      /\b(?:cooling\s*pad|laptop\s*cooler|cooler\s*pad|laptop\s*stand|aluminum\s*stand|ergonomic\s*stand|riser)\b/i
  },
  {
    reason: "Standalone RAM module",
    pattern:
      /\b(?:ram\s*stick|sodimm|so-dimm|memory\s*stick|memory\s*module|laptop\s*ram\s*(?:upgrade|only|stick))\b/i
  },
  {
    reason: "Standalone SSD / Storage",
    pattern:
      /\b(?:nvme\s*(?:m\.2\s*)?ssd|m\.2\s*(?:nvme\s*)?ssd|external\s*(?:ssd|hdd)|portable\s*(?:ssd|hdd)|ssd\s*enclosure)\b/i
  },
  {
    reason: "Replacement battery / LCD / internal part",
    pattern:
      /\b(?:battery\s*replacement|replacement\s*battery|laptop\s*battery|lcd\s*replacement|replacement\s*lcd|screen\s*replacement|replacement\s*screen|lcd\s*panel|thermal\s*paste|heatsink|cooling\s*fan|dc\s*jack|hinge\s*(?:set|kit))\b/i
  },
  {
    reason: "Docking station / Hub",
    pattern: /\b(?:docking\s*station|thunderbolt\s*dock|usb[\s-]*c\s*hub)\b/i
  }
];

const INCLUSION_CLAUSE_PATTERN =
  /(?:\(|\[|\b(?:w\/|with|inc(?:luding|ludes)?|plus|free|bundled\s+with)\b|[+&])\s*(?:[\w.-]+\s+){0,4}(?:orig(?:inal)?\s+)?(?:charger|ac\s*adapter|power\s*adapter|adapter|brick|bag|backpack|sleeve|mouse|keyboard|cooling\s*pad|stand|stylus|hub|docking\s*station|webcam|thermal\s*paste|case)\b[^()\]]*(?:\)|\])?/gi;

const PART_FOR_LAPTOP_PATTERN =
  /\b(?:charger|adapter|brick|bag|backpack|sleeve|battery|lcd|screen|panel|keyboard|fan|heatsink|hinge|bezel|palmrest|case)\s+(?:only|replacement|for)\b/i;

function stripInclusionClauses(title: string): string {
  // Repeatedly strip trailing/parenthetical inclusion items ("w/ orig charger & free bag")
  let cleaned = title;
  let prev = "";
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned
      .replace(INCLUSION_CLAUSE_PATTERN, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  return cleaned;
}

export function checkAccessory(
  input: AccessoryCheckInput
): AccessoryCheckResult {
  const title = input.title.trim();
  if (!title) {
    return { is_laptop_likely: false, accessory_reason: "Empty title" };
  }

  // Explicit "X for <laptop>" or "X only" in original title always wins
  if (PART_FOR_LAPTOP_PATTERN.test(title)) {
    for (const rule of ACCESSORY_RULES) {
      if (rule.pattern.test(title)) {
        return { is_laptop_likely: false, accessory_reason: rule.reason };
      }
    }
    return {
      is_laptop_likely: false,
      accessory_reason: "Replacement part or accessory"
    };
  }

  const strippedTitle = stripInclusionClauses(title);

  for (const rule of ACCESSORY_RULES) {
    if (rule.pattern.test(strippedTitle)) {
      // Check if title actually describes a full laptop with CPU + RAM/storage
      // (e.g. "Dell Latitude 5420 i5 16GB/256GB free mouse/bag" if missed by inclusion regex)
      const looksLikeFullLaptop = Boolean(input.hasCpu && input.hasRamOrStorage);
      const lowAccessoryPrice =
        input.price_php !== null &&
        input.price_php !== undefined &&
        input.price_php > 1000 &&
        input.price_php < 4500;

      if (!looksLikeFullLaptop || lowAccessoryPrice) {
        return { is_laptop_likely: false, accessory_reason: rule.reason };
      }
    }
  }

  // Standalone SSD/RAM titles without "nvme ssd" phrasing (e.g. "16GB DDR5 4800MHz SODIMM", "Samsung 980 Pro 1TB SSD")
  if (!input.hasCpu && /\b(?:ddr[345]|sodimm|so-dimm)\b/i.test(strippedTitle)) {
    return {
      is_laptop_likely: false,
      accessory_reason: "Standalone RAM module"
    };
  }
  if (
    !input.hasCpu &&
    !input.hasRam &&
    !input.hasLaptopModel &&
    /\b(?:ssd|hdd|nvme)\b/i.test(strippedTitle)
  ) {
    return {
      is_laptop_likely: false,
      accessory_reason: "Standalone SSD / Storage"
    };
  }

  return { is_laptop_likely: true };
}
