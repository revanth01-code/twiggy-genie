import { z } from "zod";
import type { Recommendations } from "@twiggy/shared";
import type { Environment } from "../config/env.js";
import { constraintsSchema, intersect } from "../safety/limits.js";
import type { Frame } from "./query.js";
import {
  createGeminiSemanticProvider,
  createGroqSemanticProvider,
  createSarvamSemanticProvider,
  runSemanticFailover,
  type ProviderName,
} from "./providers.js";
import { cuisines } from "./vocabulary.js";

export type SupportedLang =
  | "en"
  | "hi"
  | "hi-Latn"
  | "te"
  | "te-Latn"
  | "ta"
  | "kn"
  | "ml";

/**
 * Zero-token script and lexical detector for supported Indian languages and Romanized varieties.
 */
export function detectLanguage(text: string): SupportedLang {
  if (/[\u0C00-\u0C7F]/.test(text)) return "te";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta";
  if (/[\u0C80-\u0CFF]/.test(text)) return "kn";
  if (/[\u0D00-\u0D7F]/.test(text)) return "ml";
  const lower = text.toLowerCase();
  if (
    /\b(lopala|kavali|chupinchu|cheyyi|cheyandi|pettu|vaddu|modati|rendu|rendodi|teesko|naku|naaku|naa|ravali|lo|undali)\b/.test(
      lower,
    )
  ) {
    return "te-Latn";
  }
  if (/\b(ulla|venum|vendam|kaattu|pannu|rendavathu|kammi|konjam)\b/.test(lower)) {
    return "ta";
  }
  if (/\b(olage|beku|beda|torisu|maadu|eradaneyadu)\b/.test(lower)) {
    return "kn";
  }
  if (/\b(thazhe|venam|venda|kaanikku|cheyyu|randamatheth)\b/.test(lower)) {
    return "ml";
  }
  if (
    /\b(ke andar|ke ander|chahiye|nahi|dikhao|dikaho|kar do|karo|bhai|pehle|pehla|wala|thanda|peena|kuch|khali|kahan|naashta|meetha|mithai|mangwa)\b/.test(
      lower,
    )
  ) {
    return "hi-Latn";
  }
  return "en";
}

export function resolveConversationLanguage(
  message: string,
  history: ReadonlyArray<{ role: string; content: string }>,
): SupportedLang {
  const direct = detectLanguage(message);
  if (direct !== "en") return direct;
  const trimmed = message.trim();
  const isShortFollowUp =
    /^(?:yes|y|confirm|approve|go ahead|place(?: the)? order|same budget)[.!।]*$/i.test(trimmed) ||
    /^(?:make it \w+|(?:the )?(?:first|second|third) one|(?:view|show) my cart|remove (?:the )?(?:first|second|third) one)[.?!]*$/i.test(trimmed) ||
    /^(?:(?:for|under)\s+)?(?:₹|rs\.?\s*)?\d+\??$/i.test(trimmed);
  if (!isShortFollowUp) return direct;
  for (const msg of history) {
    if (msg.role === "USER" && msg.content !== message) {
      const priorLang = detectLanguage(msg.content);
      if (priorLang !== "en") return priorLang;
      break;
    }
  }
  return direct;
}

export type LocalizedMessageKey =
  | "order_placed"
  | "clarify_generic"
  | "no_results_absent"
  | "no_results_filtered"
  | "preview_confirm"
  | "rate_limited"
  | "timeout"
  | "provider_unavailable"
  | "cart_empty"
  | "cart_summary";

const templates: Record<SupportedLang, Record<LocalizedMessageKey, string>> = {
  en: {
    order_placed: "Your order was placed successfully.",
    clarify_generic: "Which dish or cuisine would you like?",
    no_results_absent: "I found no {label} listings in {city}’s catalogue. Which other dish should I check?",
    no_results_filtered:
      "No eligible {label} in {city} match your profile, cart and requested limits at open restaurants. Which other option should I check?",
    preview_confirm:
      "{items} from {restaurant} — ₹{total}, estimated {eta} minutes. Confirm this order?",
    rate_limited: "The AI provider is rate-limited. Please try again shortly.",
    timeout: "The response timed out. Please try again.",
    provider_unavailable: "The AI service is temporarily unavailable.",
    cart_empty: "Your cart is empty. Which dish would you like to add?",
    cart_summary: "Your cart has {items} (₹{total}). Say \"preview\" when you are ready to review checkout.",
  },
  hi: {
    order_placed: "आपका ऑर्डर सफलतापूर्वक प्लेस हो गया है।",
    clarify_generic: "कृपया बताएं कि आप कौन-सा व्यंजन या व्यंजन शैली चाहते हैं?",
    no_results_absent: "{city} के कैटलॉग में {label} उपलब्ध नहीं है। कोई अन्य व्यंजन देखें?",
    no_results_filtered:
      "{city} में आपकी प्रोफ़ाइल, कार्ट और सीमाओं के अनुसार कोई उपयुक्त {label} नहीं मिला। कोई अन्य विकल्प देखें?",
    preview_confirm:
      "{restaurant} से {items} — ₹{total}, अनुमानित {eta} मिनट। क्या आप इस ऑर्डर की पुष्टि करते हैं?",
    rate_limited: "एआई सेवा पर अभी अधिक अनुरोध हैं। कृपया थोड़ी देर बाद पुनः प्रयास करें।",
    timeout: "प्रतिक्रिया में समय समाप्त हो गया। कृपया पुनः प्रयास करें।",
    provider_unavailable: "एआई सेवा अस्थायी रूप से अनुपलब्ध है।",
    cart_empty: "आपका कार्ट खाली है। आप कौन-सा व्यंजन जोड़ना चाहेंगे?",
    cart_summary: "आपके कार्ट में {items} (₹{total}) हैं। चेकआउट के लिए \"preview\" कहें।",
  },
  "hi-Latn": {
    order_placed: "Aapka order successfully place ho gaya hai.",
    clarify_generic: "Kripya batayein aap kaun-si dish ya cuisine order karna chahte hain?",
    no_results_absent: "{city} ke catalogue mein {label} available nahi hai. Koi aur dish check karein?",
    no_results_filtered:
      "{city} mein aapki profile, cart aur limits ke hisaab se koi eligible {label} nahi mila. Koi aur option check karein?",
    preview_confirm:
      "{restaurant} se {items} — ₹{total}, lagbhag {eta} minutes. Kya aap yeh order confirm karte hain?",
    rate_limited: "AI service abhi busy hai. Kripya thodi der baad dobara try karein.",
    timeout: "Response timeout ho gaya. Kripya dobara try karein.",
    provider_unavailable: "AI service abhi temporary roop se available nahi hai.",
    cart_empty: "Aapka cart khali hai. Kaun-si dish add karein?",
    cart_summary: "Aapke cart mein {items} (₹{total}) hain. Checkout preview ke liye \"preview\" bolein.",
  },
  te: {
    order_placed: "మీ ఆర్డర్ విజయవంతంగా ప్లేస్ చేయబడింది.",
    clarify_generic: "దయచేసి మీకు ఏ వంటకం లేదా వంటకాల శైలి కావాలో చెప్పండి?",
    no_results_absent: "{city} కేటలాగ్‌లో {label} అందుబాటులో లేదు. వేరే వంటకం చూడమంటారా?",
    no_results_filtered:
      "{city} లో మీ ప్రొఫైల్, కార్ట్ మరియు పరిమితులకు సరిపోయే {label} దొరకలేదు. వేరే ఎంపిక చూడమంటారా?",
    preview_confirm:
      "{restaurant} నుండి {items} — ₹{total}, అంచనా {eta} నిమిషాలు. ఈ ఆర్డర్‌ను కన్ఫర్మ్ చేయమంటారా?",
    rate_limited: "ఏఐ సేవపై ప్రస్తుతం రద్దీ ఎక్కువగా ఉంది. దయచేసి కాసేపటి తర్వాత మళ్ళీ ప్రయత్నించండి.",
    timeout: "సమాధానం రావడానికి సమయం ముగిసింది. దయచేసి మళ్ళీ ప్రయత్నించండి.",
    provider_unavailable: "ఏఐ సేవ తాత్కాలికంగా అందుబాటులో లేదు.",
    cart_empty: "మీ కార్ట్ ఖాళీగా ఉంది. ఏ వంటకం యాడ్ చేయమంటారు?",
    cart_summary: "మీ కార్ట్‌లో {items} (₹{total}) ఉన్నాయి. చెక్అవుట్ ప్రివ్యూ కోసం \"preview\" అని చెప్పండి.",
  },
  "te-Latn": {
    order_placed: "Mee order successfully place ayyindi.",
    clarify_generic: "Dayachesi meeku ye dish leda cuisine kavalo cheppandi?",
    no_results_absent: "{city} catalogue lo {label} ledu. Vere dish check cheyamantara?",
    no_results_filtered:
      "{city} lo mee profile, cart mariyu limits ki tagga {label} dorakaledu. Vere option chudamantara?",
    preview_confirm:
      "{restaurant} nundi {items} — ₹{total}, sumaru {eta} nimishalu. Ee order confirm cheyamantara?",
    rate_limited: "AI service ipudu busy ga undi. Dayachesi konchem sepu tarvata malli try cheyandi.",
    timeout: "Response time out ayyindi. Dayachesi malli try cheyandi.",
    provider_unavailable: "AI service prastutam available ga ledu.",
    cart_empty: "Mee cart khali ga undi. Ye dish add cheyamantara?",
    cart_summary: "Mee cart lo {items} (₹{total}) unnayi. Checkout preview kosam \"preview\" cheppandi.",
  },
  ta: {
    order_placed: "உங்கள் ஆர்டர் வெற்றிகரமாக பதிவு செய்யப்பட்டது.",
    clarify_generic: "உங்களுக்கு எந்த உணவு அல்லது வகை வேண்டும் என்று கூறவும்?",
    no_results_absent: "{city} பட்டியலில் {label} இல்லை. வேறு உணவைப் பார்க்கலாமா?",
    no_results_filtered:
      "{city} இல் உங்கள் சுயவிவரம் மற்றும் வரம்புகளுக்கு ஏற்ற {label} கிடைக்கவில்லை. வேறு விருப்பத்தைப் பார்க்கலாமா?",
    preview_confirm:
      "{restaurant} இலிருந்து {items} — ₹{total}, சுமார் {eta} நிமிடங்கள். இந்த ஆர்டரை உறுதிப்படுத்தலாமா?",
    rate_limited: "AI சேவை தற்போது அதிக பயன்பாட்டில் உள்ளது. சிறிது நேரம் கழித்து மீண்டும் முயற்சிக்கவும்.",
    timeout: "பதில் நேரம் முடிந்தது. மீண்டும் முயற்சிக்கவும்.",
    provider_unavailable: "AI சேவை தற்காலிகமாக கிடைக்கவில்லை.",
    cart_empty: "உங்கள் கார்ட் காலியாக உள்ளது. எந்த உணவைச் சேர்க்க விரும்பிறீர்கள்?",
    cart_summary: "உங்கள் கார்ட்டில் {items} (₹{total}) உள்ளன. செக்அவுட் பார்க்க \"preview\" எனக் கூறவும்.",
  },
  kn: {
    order_placed: "ನಿಮ್ಮ ಆರ್ಡರ್ ಯಶಸ್ವಿಯಾಗಿ ಪ್ಲೇಸ್ ಆಗಿದೆ.",
    clarify_generic: "ನಿಮಗೆ ಯಾವ ಖಾದ್ಯ ಅಥವಾ ಪಾಕಪದ್ಧತಿ ಬೇಕು ಎಂದು ತಿಳಿಸಿ?",
    no_results_absent: "{city} ಕ್ಯಾಟಲಾಗ್‌ನಲ್ಲಿ {label} ಲಭ್ಯವಿಲ್ಲ. ಬೇರೆ ಖಾದ್ಯವನ್ನು ಪರಿಶೀಲಿಸಲೇ?",
    no_results_filtered:
      "{city} ನಲ್ಲಿ ನಿಮ್ಮ ಪ್ರೊಫೈಲ್ ಮತ್ತು ಮಿತಿಗಳಿಗೆ ಹೊಂದುವ {label} ಕಂಡುಬಂದಿಲ್ಲ. ಬೇರೆ ಆಯ್ಕೆಯನ್ನು ನೋಡೋಣವೇ?",
    preview_confirm:
      "{restaurant} ನಿಂದ {items} — ₹{total}, ಅಂದಾಜು {eta} ನಿಮಿಷಗಳು. ಈ ಆರ್ಡರ್ ದೃಢೀಕರಿಸುವುದೇ?",
    rate_limited: "AI ಸೇವೆಯಲ್ಲಿ ಈಗ ದಟ್ಟಣೆ ಹೆಚ್ಚಿದೆ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    timeout: "ಪ್ರತಿಕ್ರಿಯೆಯ ಸಮಯ ಮೀರಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    provider_unavailable: "AI ಸೇವೆ ತಾತ್ಕಾಲಿಕವಾಗಿ ಲಭ್ಯವಿಲ್ಲ.",
    cart_empty: "ನಿಮ್ಮ ಕಾರ್ಟ್ ಖಾಲಿಯಾಗಿದೆ. ಯಾವ ಖಾದ್ಯವನ್ನು ಸೇರಿಸಬೇಕು?",
    cart_summary: "ನಿಮ್ಮ ಕಾರ್ಟ್‌ನಲ್ಲಿ {items} (₹{total}) ಇದೆ. ಚೆಕ್‌ಔಟ್ ಪ್ರಿವ್ಯೂಗಾಗಿ \"preview\" ಎಂದು ಹೇಳಿ.",
  },
  ml: {
    order_placed: "നിങ്ങളുടെ ഓർഡർ വിജയകരമായി നൽകിയിരിക്കുന്നു.",
    clarify_generic: "നിങ്ങൾക്ക് ഏത് വിഭവം വേണമെന്ന് വ്യക്തമാക്കാമോ?",
    no_results_absent: "{city} കാറ്റലോഗിൽ {label} ലഭ്യമല്ല. മറ്റൊരു വിഭവം നോക്കട്ടെ?",
    no_results_filtered:
      "{city} ൽ നിങ്ങളുടെ പ്രൊഫൈലിനും പരിധികൾക്കും അനുയോജ്യമായ {label} കണ്ടെത്തിയില്ല. മറ്റൊരു ഓപ്ഷൻ നോക്കട്ടെ?",
    preview_confirm:
      "{restaurant} ൽ നിന്ന് {items} — ₹{total}, ഏകദേശം {eta} മിനിറ്റ്. ഈ ഓർഡർ സ്ഥിരീകരിക്കട്ടെ?",
    rate_limited: "AI സേവനം ഇപ്പോൾ തിരക്കിലാണ്. ദയവായി അല്പസമയത്തിന് ശേഷം വീണ്ടും ശ്രമിക്കുക.",
    timeout: "പ്രതികരണ സമയം കഴിഞ്ഞു. ദയവായി വീണ്ടും ശ്രമിക്കുക.",
    provider_unavailable: "AI സേവനം താൽക്കಾಲಿಕವಾಗಿ ലഭ്യമല്ല.",
    cart_empty: "നിങ്ങളുടെ കാർട്ട് ശൂന്യമാണ്. ഏത് വിഭവം ചേർക്കണം?",
    cart_summary: "നിങ്ങളുടെ കാർട്ടിൽ {items} (₹{total}) ഉണ്ട്. ചെക്ക്ഔട്ട് പ്രിവ്യൂവിനായി \"preview\" എന്ന് പറയൂ.",
  },
};

export function localizeMessage(
  lang: SupportedLang,
  key: LocalizedMessageKey,
  params: Record<string, string | number> = {},
): string {
  let msg = templates[lang]?.[key] ?? templates.en[key];
  for (const [k, v] of Object.entries(params)) {
    msg = msg.replaceAll(`{${k}}`, String(v));
  }
  return msg;
}

// Strict semantic frame schema: checkout authorization ("approve", "place_order") is intentionally excluded.
export const semanticFrameSchema = z
  .object({
    intent: z.enum([
      "read",
      "add",
      "set_quantity",
      "swap",
      "remove",
      "clear",
      "preview",
      "track",
      "cancel",
      "clarify",
    ]),
    query: z.string().nullable(),
    cuisine: z.string().nullable(),
    diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).nullable(),
    excluded_allergens: z.array(z.string()),
    max_total: z.number().int().positive().nullable(),
    max_eta: z.number().int().positive().nullable(),
    min_spice_level: z.number().int().min(0).max(5).nullable(),
    max_spice_level: z.number().int().min(0).max(5).nullable(),
    quantity: z.number().int().min(1).max(20).nullable(),
    referenceIndex: z.number().int().min(0).max(5).nullable(),
    clarificationQuestion: z.string().nullable(),
  })
  .strict();

export type SemanticFrame = z.infer<typeof semanticFrameSchema>;

export function mapSemanticFrameToRoute(
  parsed: SemanticFrame,
  rawMessage: string,
  detectedLang: SupportedLang,
  previous?: Recommendations,
): Frame {
  const rawConstraints = {
    ...(parsed.diet ? { diet: parsed.diet } : {}),
    ...(parsed.excluded_allergens.length ? { excluded_allergens: parsed.excluded_allergens } : {}),
    ...(parsed.max_total !== null ? { max_total: parsed.max_total } : {}),
    ...(parsed.max_eta !== null ? { max_eta: parsed.max_eta } : {}),
    ...(parsed.min_spice_level !== null ? { min_spice_level: parsed.min_spice_level } : {}),
    ...(parsed.max_spice_level !== null ? { max_spice_level: parsed.max_spice_level } : {}),
  };
  const validConstraints = constraintsSchema.safeParse(rawConstraints);
  const limits = validConstraints.success ? validConstraints.data : {};
  const inherited = previous ? intersect(constraintsSchema.parse(previous.constraints), limits) : limits;
  if (limits.max_total !== undefined) inherited.max_total = limits.max_total;
  if (limits.max_eta !== undefined) inherited.max_eta = limits.max_eta;

  const matchedCuisine = parsed.cuisine
    ? cuisines.find((c) => c.toLowerCase() === parsed.cuisine?.toLowerCase())
    : undefined;
  const genericQuery = /^(?:food|spicy food|veg food|vegetarian food|jain food|something|anything|dishes?|meals?)$/i;
  const cleanQuery = parsed.query && !genericQuery.test(parsed.query.trim()) ? parsed.query.trim() : undefined;
  const search: NonNullable<Frame["search"]> = {
    ...(matchedCuisine ? { cuisine: matchedCuisine } : {}),
    ...(cleanQuery ? { query: cleanQuery } : {}),
    ...(!matchedCuisine && !cleanQuery && previous?.filters ? previous.filters : {}),
  };

  if (parsed.intent === "clarify") {
    return {
      normalized: rawMessage.trim(),
      intent: "clarify",
      route: "clarify",
      constraints: limits,
      evidence: "multilingual semantic clarify",
      explicitAction: false,
      chooseOne: false,
      question:
        parsed.clarificationQuestion?.trim() || localizeMessage(detectedLang, "clarify_generic"),
    };
  }

  if (
    (parsed.intent === "read" || parsed.intent === "preview") &&
    isCartViewRequest(rawMessage)
  ) {
    return {
      normalized: rawMessage.trim(),
      intent: "read",
      route: "view_cart",
      constraints: {},
      evidence: "multilingual semantic view cart",
      explicitAction: false,
      chooseOne: false,
    };
  }

  if (parsed.intent === "preview") {
    return {
      normalized: rawMessage.trim(),
      intent: "preview",
      route: "preview",
      constraints: {},
      evidence: "multilingual semantic preview",
      explicitAction: true,
      chooseOne: false,
    };
  }

  if (parsed.intent === "track" || parsed.intent === "cancel") {
    return {
      normalized: rawMessage.trim(),
      intent: parsed.intent,
      route: "order",
      constraints: {},
      evidence: "multilingual semantic order lifecycle",
      explicitAction: true,
      chooseOne: false,
    };
  }

  if (parsed.intent === "set_quantity" && parsed.quantity !== null) {
    return {
      normalized: rawMessage.trim(),
      intent: "set_quantity",
      route: "edit",
      constraints: {},
      quantity: parsed.quantity,
      evidence: "multilingual semantic quantity edit",
      explicitAction: true,
      chooseOne: false,
    };
  }

  if (parsed.intent === "add" && parsed.referenceIndex !== null && previous?.items[parsed.referenceIndex]) {
    const candidate = previous.items[parsed.referenceIndex]!;
    return {
      normalized: rawMessage.trim(),
      intent: "add",
      route: "select",
      dishId: candidate.id,
      reference: previous.source,
      constraints: inherited,
      ...(parsed.quantity !== null ? { quantity: parsed.quantity } : {}),
      evidence: "multilingual semantic candidate selection",
      explicitAction: true,
      chooseOne: false,
    };
  }

  if (parsed.intent === "read") {
    return {
      normalized: rawMessage.trim(),
      intent: "read",
      route: "search",
      search,
      constraints: previous ? inherited : limits,
      ...(parsed.quantity !== null ? { quantity: parsed.quantity } : {}),
      ...(previous?.source ? { reference: previous.source } : {}),
      evidence: "multilingual semantic search",
      explicitAction: false,
      chooseOne: false,
    };
  }

  return {
    normalized: rawMessage.trim(),
    intent: parsed.intent,
    route: "model",
    search,
    constraints: previous ? inherited : limits,
    ...(parsed.quantity !== null ? { quantity: parsed.quantity } : {}),
    evidence: "multilingual semantic model fallback",
    explicitAction: true,
    chooseOne: false,
  };
}

export async function extractSemanticFrame(options: {
  env: Pick<
    Environment,
    | "geminiApiKey"
    | "geminiModel"
    | "sarvamApiKey"
    | "sarvamModel"
    | "groqApiKey"
    | "llmModel"
    | "semanticProviderOrder"
  >;
  text: string;
  previous?: Recommendations;
  abortSignal: AbortSignal;
  onRequest?: () => void;
}): Promise<{
  provider: ProviderName;
  modelId: string;
  frame: SemanticFrame;
  inputTokens: number;
  outputTokens: number;
}> {
  const systemPrompt =
    "You are a multilingual Indian food-ordering semantic parser for Twiggy Genie. " +
    "Understand English, Hindi, Hinglish, Telugu, Romanized Telugu, Tamil, Kannada, Malayalam, and code-mixed inputs. " +
    `Allowed cuisines: ${cuisines.join(", ")}. ` +
    "Allowed diets: veg, jain, eggetarian, nonveg. Allowed allergens: peanut, tree_nut, dairy, egg, soy, gluten, shellfish. " +
    "Intent rules: " +
    "- Browsing/showing/finding/recommending food ('show', 'dikhao', 'చూపించు', 'காட்டு', 'ತೋರಿಸು', 'കാണിക്കൂ', 'kavali', 'chahiye') => intent='read'. " +
    "- intent='preview' is ONLY for reviewing an existing cart before checkout ('preview order', 'checkout'). Never use 'preview' for food discovery. " +
    "- Selecting a displayed candidate or explicit add => intent='add' (set 0-based referenceIndex if selecting from candidates). " +
    "- Changing quantity ('make it two', 'రెండు ప్లేట్లు పెట్టు') => intent='set_quantity'. " +
    "- Order status => intent='track'; cancelling order => intent='cancel'. " +
    "- Vague requests ('something refreshing and filling') or bare dish negations without an alternative ('don't show biryani', 'నాకు బిర్యానీ వద్దు') => intent='clarify' with a short clarificationQuestion in the user's language. " +
    "Map meetha/mithai/sweet => cuisine='Desserts'; tiffins/nashta => cuisine='South Indian'. " +
    "Map spicy/teekha => min_spice_level=3; mild/kam teekha/kammi spicy => max_spice_level=2. " +
    "Set query=null when no specific dish or restaurant name is requested (never put 'food', 'spicy food', or 'veg food' into query). " +
    "Distinguish quantity (servings 1-20, e.g. 'Three people') from max_total (budget INR, e.g. 'under 500') and max_eta (minutes, e.g. '30 minutes lo ravali'). " +
    "Never invent dish names, restaurant names, or prices.";

  const userPrompt = JSON.stringify({
    message: options.text,
    previousContext: options.previous
      ? {
          candidates: options.previous.items.map((i) => ({ id: i.id, name: i.name })),
          filters: options.previous.filters,
          constraints: options.previous.constraints,
        }
      : null,
  });

  const registry = {
    gemini: createGeminiSemanticProvider(options.env.geminiApiKey, options.env.geminiModel),
    sarvam: createSarvamSemanticProvider(options.env.sarvamApiKey, options.env.sarvamModel),
    groq: createGroqSemanticProvider(options.env.groqApiKey, options.env.llmModel),
  } as const;

  const ordered = options.env.semanticProviderOrder.map((name) => registry[name]);
  return runSemanticFailover(ordered, {
    systemPrompt,
    userPrompt,
    abortSignal: options.abortSignal,
    onRequest: options.onRequest,
  });
}

// ============================================================================
// Phase 9.10B — Deterministic Multilingual Normalization & Lexicon Helpers
// ============================================================================

const CART_VIEW_TERMS = [
  "cart",
  "कार्ट",
  "కార్ట్",
  "கார்ட்",
  "ಕಾರ್ಟ್",
  "കാർട്ട്",
];

const CART_VIEW_MODIFIER_VERBS = [
  "add", "remove", "clear", "empty", "delete", "swap", "replace",
  "daal", "hatao", "khali", "teesko", "cheyyi", "pettu",
  "जोड़ो", "हटाओ", "खाली", "యాడ్", "తీసెయ్యి", "ఖాళీ",
  "சேர்", "நீக்கு", "காலி", "ಸೇರಿಸಿ", "ಖಾಲಿ", "ചേർക്കൂ", "ഒഴിവാക്കൂ",
];

/**
 * Recognizes cart-viewing requests across English, Hindi, Hinglish, Telugu,
 * Romanized Telugu, Tamil, Kannada, and Malayalam without triggering preview_order.
 */
export function isCartViewRequest(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  const mentionsCart = CART_VIEW_TERMS.some((term) => lower.includes(term));
  if (!mentionsCart) return false;
  if (CART_VIEW_MODIFIER_VERBS.some((verb) => lower.includes(verb))) return false;
  return true;
}

const APPROVAL_TOKENS = [
  "yes", "confirm", "approve", "ok", "haan", "sare", "सरे", "हाँ", "సరే", "కన్ఫర్మ్",
  "சரி", "உறுதிப்படுத்த", "ಸರಿ", "ಕನ್ಫರ್ಮ್", "ശരി", "കൺഫേം",
];

const CONDITIONAL_MODIFIER_TOKENS = [
  "but", "only if", "unless", "except", "instead",
  "lekin", "par", "magar", "mat", "nahi",
  "kani", "kaani", "vaddu", "kadu",
  "लेकिन", "पर", "मत", "नहीं",
  "కానీ", "వద్దు", "కాదు",
  "ஆனால்", "வேண்டாம்",
  "ಆದರೆ", "ಬೇಡ",
  "പക്ഷെ", "വേണ്ട", "ചെയ്യേണ്ട",
];

export function hasModifiedApprovalCue(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  const hasApproval = APPROVAL_TOKENS.some((tok) => lower.includes(tok));
  if (!hasApproval) return false;
  return CONDITIONAL_MODIFIER_TOKENS.some((cue) => lower.includes(cue));
}

const NUMBER_WORD_ENTRIES: ReadonlyArray<[string, string]> = [
  ["one", "1"], ["two", "2"], ["three", "3"], ["four", "4"], ["five", "5"],
  ["एक", "1"], ["दो", "2"], ["तीन", "3"], ["चार", "4"], ["पांच", "5"], ["पाँच", "5"],
  ["ek", "1"], ["do", "2"], ["teen", "3"], ["char", "4"], ["paanch", "5"], ["doosra", "second"], ["pehla", "first"], ["teesra", "third"],
  ["ఒకటి", "1"], ["రెండు", "2"], ["మూడు", "3"], ["నాలుగు", "4"], ["ఐదు", "5"],
  ["మొదటి", "first"], ["మొదటిది", "first"], ["రెండో", "second"], ["రెండోది", "second"], ["మూడో", "third"],
  ["okati", "1"], ["rendu", "2"], ["moodu", "3"], ["mugguriki", "3"], ["nalugu", "4"],
  ["modati", "first"], ["rendodi", "second"],
  ["இரண்டு", "2"], ["மூன்று", "3"], ["முதல்", "first"], ["இரண்டாவது", "second"],
  ["ಎರಡು", "2"], ["ಮೂರು", "3"], ["ಮೊದಲನೆಯದು", "first"], ["ಎರಡನೆಯದು", "second"],
  ["രണ്ട്", "2"], ["മൂന്ന്", "3"], ["ആദ്യത്തേത്", "first"], ["രണ്ടാമത്തേത്", "second"],
];

const TERM_NORMALIZATION_ENTRIES: ReadonlyArray<[string, string]> = [
  // Multi-word typo / alias normalization
  ["chiness noodels", "chinese noodles"],
  ["chiness", "chinese"],
  ["noodels", "noodles"],
  ["tiffins", "south indian"],
  ["tiffin", "south indian"],
  ["టిఫిన్స్", "south indian"],
  ["డిபன்", "south indian"],
  ["டிபன்", "south indian"],
  ["ತಿಂಡಿ", "south indian"],
  ["नाश्ता", "south indian"],
  ["दक्षिण भारतीय", "south indian"],
  ["సౌత్ ఇండియన్", "south indian"],
  ["சவுத் இந்தியன்", "south indian"],
  ["ದಕ್ಷಿಣ ಭಾರತದ", "south indian"],
  ["സൗത്ത് ഇന്ത്യൻ", "south indian"],
  ["उत्तर भारतीय", "north indian"],
  // Diet terms
  ["शाकाहारी", "veg"],
  ["వెజ్", "veg"],
  ["శాకాహార", "veg"],
  ["சைவ", "veg"],
  ["ಸಸ್ಯಾಹಾರಿ", "veg"],
  ["വെജ്", "veg"],
  ["जैन", "jain"],
  ["జైన్", "jain"],
  ["ஜெயின்", "jain"],
  ["ಜೈನ್", "jain"],
  ["ജൈൻ", "jain"],
  // Allergen terms
  ["मूंगफली", "peanut"],
  ["పల్లీలు", "peanut"],
  ["వేர்க்கடலை", "peanut"],
  ["ಕಡಲೆಕಾಯಿ", "peanut"],
  ["നിലക്കടല", "peanut"],
  ["दूध", "dairy"],
  ["डेयरी", "dairy"],
  ["పాలు", "dairy"],
  ["பால்", "dairy"],
  ["ಹಾಲು", "dairy"],
  ["പാൽ", "dairy"],
  ["सोया", "soy"],
  ["సోయా", "soy"],
  // Sweets / Desserts
  ["मीठा", "desserts"],
  ["स्వీట్", "desserts"],
  ["డెజర్ట్", "desserts"],
  ["இனிப்பு", "desserts"],
  ["ಸಿಹಿ", "desserts"],
  ["മധുരമുള്ള", "desserts"],
  ["ഡെസേർട്ട്", "desserts"],
  // Allergen negation postpositions (mapped to "no" for restrictions() compatibility)
  ["లేకుండా", "no"],
  ["lekunda", "no"],
  ["के बिना", "no"],
  ["बिना", "no"],
  ["bina", "no"],
  ["இல்லாத", "no"],
  ["ಇಲ್ಲದ", "no"],
  ["ഇല്ലാത്ത", "no"],
  // Budget / ETA postpositions
  ["के अंदर", "under"],
  ["के नीचे", "under"],
  ["లోపల", "under"],
  ["లోపు", "under"],
  ["ரூபாய்க்குள்", "under"],
  ["உள்ளே", "under"],
  ["ಒಳಗೆ", "under"],
  ["രൂപയ്ക്ക് താഴെ", "under"],
  ["താഴെ", "under"],
  ["मिनट", "minutes"],
  ["నిమిషాల్లో", "minutes"],
  ["nimishallo", "minutes"],
  ["நிமிடங்களுக்குள்", "minutes"],
  ["ನಿಮಿಷದಲ್ಲಿ", "minutes"],
  ["മിനിറ്റിനുള്ളിൽ", "minutes"],
  // Same budget variants
  ["wahi budget", "same budget"],
  ["adhe budget", "same budget"],
];

export interface NormalizedMultilingualText {
  original: string;
  normalized: string;
  detectedLang: SupportedLang;
}

/**
 * Produces a normalized representation of multilingual text while preserving
 * the original raw input separately. Never mutates or discards `original`.
 */
export function normalizeMultilingualText(raw: string): NormalizedMultilingualText {
  const detectedLang = detectLanguage(raw);
  let text = raw.normalize("NFKC").replace(/[’‘]/g, "'").trim().toLowerCase();
  for (const [src, dst] of TERM_NORMALIZATION_ENTRIES) {
    if (text.includes(src)) {
      text = text.replaceAll(src, ` ${dst} `);
    }
  }
  for (const [src, dst] of NUMBER_WORD_ENTRIES) {
    if (text.includes(src)) {
      // Only replace standalone ASCII tokens on word boundaries; native-script tokens directly.
      if (/^[a-z]+$/.test(src)) {
        text = text.replace(new RegExp(`\\b${src}\\b`, "g"), dst);
      } else {
        text = text.replaceAll(src, ` ${dst} `);
      }
    }
  }
  text = text
    .replace(/\b(\d+)\s+under\b/g, "under $1")
    .replace(/\b(\d+)\s+minutes\b/g, "within $1 minutes")
    .replace(/\b([a-z_]+)\s+no\b/g, "no $1");
  return {
    original: raw,
    normalized: text.replace(/\s+/g, " ").trim(),
    detectedLang,
  };
}

/**
 * Shared deterministic extractor for multilingual cart quantity edits
 * (e.g. "change quantity to 2", "2 plates pettu", "2 कर दो", "2 ஆக்கு").
 */
export function extractMultilingualQuantityEdit(mlNormalized: string): number | undefined {
  const m =
    mlNormalized.match(/\b(?:make it|set quantity|change quantity|quantity)\s*(?:to\s*)?(\d+)\b/) ??
    mlNormalized.match(
      /(?:^|\s)(\d+)\s*(?:plates?|ప్లేట్లు|பிளேட்|ಪ್ಲೇಟ್|പ്ലേറ്റ്)?\s*(?:kar do|कर दो|cheyyi|చెయ్యి|చేయి|pettu|పెట్టు|மாற்று|ஆக்கு|ಮಾಡಿ|ಆಕೂ|ആക്കൂ)(?:\s|$|[,.!])/
    );
  if (!m) return undefined;
  const qty = Number(m[1]);
  return Number.isInteger(qty) && qty >= 1 && qty <= 20 ? qty : undefined;
}
