import { describe, expect, it } from "vitest";
import { isPureApproval } from "@twiggy/shared";
import { approvalIncludesModification } from "../../src/genie/confirmation-controller.js";
import {
  hasModifiedApprovalCue,
  isCartViewRequest,
  normalizeMultilingualText,
} from "../../src/genie/multilingual.js";
import { interpret } from "../../src/genie/query.js";
import type { Recommendations } from "@twiggy/shared";

describe("Phase 9.10B Deterministic Multilingual Intelligence", () => {
  it("detects modified/conditional approvals across languages and never authorizes checkout", () => {
    const modifiedCases = [
      "Yes, but change quantity to two",
      "Confirm only if under 300",
      "Haan, par quantity 2 kar do",
      "Sare kani rendu plates cheyyi",
      "Ok kani 350 lopala unte ne order cheyyi",
      "సరే కానీ రెండు ప్లేట్లు చెయ్యి",
      "சரி ஆனால் அளவை இரண்டு ஆக்கு",
      "ಸರಿ ಆದರೆ ಎರಡು ಪ್ಲೇಟ್ ಮಾಡಿ",
      "ശരി പക്ഷെ രണ്ട് പ്ലേറ്റ് ആക്കൂ",
    ];

    for (const msg of modifiedCases) {
      expect(isPureApproval(msg)).toBe(false);
      expect(approvalIncludesModification(msg)).toBe(true);
      expect(hasModifiedApprovalCue(msg)).toBe(true);
      const frame = interpret(msg);
      expect(["edit", "search", "model"]).toContain(frame.route);
    }

    // Pure approvals still work deterministically.
    expect(isPureApproval("Yes, place the order")).toBe(true);
    expect(isPureApproval("haan order confirm kar do")).toBe(true);
  });

  it("detects native-script and transliterated view_cart without misclassifying cart mutations", () => {
    const viewCartPhrases = [
      "View my cart",
      "Mera cart dikhao",
      "मेरा कार्ट दिखाओ",
      "నా కార్ట్ చూపించు",
      "Naa cart chupinchu",
      "என் கார்ட் காட்டு",
      "ನನ್ನ ಕಾರ್ಟ್ ತೋರಿಸಿ",
      "എന്റെ കാർട്ട് കാണിക്കൂ",
    ];
    for (const msg of viewCartPhrases) {
      expect(isCartViewRequest(msg)).toBe(true);
      expect(interpret(msg).route).toBe("view_cart");
    }

    // Cart-modifying phrases must NOT be classified as view_cart.
    expect(isCartViewRequest("Teesra wala daal do cart mein")).toBe(false);
    expect(isCartViewRequest("पहला विकल्प कार्ट से हटाओ")).toBe(false);
    expect(isCartViewRequest("Clear my cart")).toBe(false);
  });

  it("normalizes multilingual numbers, diets, allergens, budgets and preserves original text separately", () => {
    const te = normalizeMultilingualText("పల్లీలు లేకుండా జైన్ ఫుడ్ 400 లోపల");
    expect(te.original).toBe("పల్లీలు లేకుండా జైన్ ఫుడ్ 400 లోపల");
    expect(te.detectedLang).toBe("te");
    expect(te.normalized).toContain("peanut");
    expect(te.normalized).toContain("jain");
    expect(te.normalized).toContain("under");

    const frameTe = interpret("పల్లీలు లేకుండా జైన్ ఫుడ్ 400 లోపల");
    expect(frameTe.constraints.diet).toBe("jain");
    expect(frameTe.constraints.excluded_allergens).toContain("peanut");
    expect(frameTe.constraints.max_total).toBe(400);

    const hi = normalizeMultilingualText("शाकाहारी खाना बिना दूध के 350 के अंदर");
    expect(hi.original).toBe("शाकाहारी खाना बिना दूध के 350 के अंदर");
    expect(hi.detectedLang).toBe("hi");
    const frameHi = interpret("शाकाहारी खाना बिना दूध के 350 के अंदर");
    expect(frameHi.constraints.diet).toBe("veg");
    expect(frameHi.constraints.excluded_allergens).toContain("dairy");
    expect(frameHi.constraints.max_total).toBe(350);
  });

  it("preserves existing budget constraints for same budget / wahi budget / adhe budget", () => {
    const previous: Recommendations = {
      source: "search:1",
      filters: { cuisine: "South Indian" },
      constraints: { max_total: 420, diet: "veg" },
      items: [],
    };
    expect(interpret("Same budget", previous).constraints.max_total).toBe(420);
    expect(interpret("Wahi budget mein dosa dikhao", previous).constraints.max_total).toBe(420);
    expect(interpret("Adhe budget lo paneer chupinchu", previous).constraints.max_total).toBe(420);
  });
});
