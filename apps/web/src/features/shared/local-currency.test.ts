import { describe, expect, it } from "vitest";
import { localCurrency } from "./local-currency";

describe("the money a person thinks in", () => {
  it("is that of the country their browser names", () => {
    expect(localCurrency(["tr-TR", "en-US"], "en")).toBe("TRY");
    expect(localCurrency(["en-GB"], "en")).toBe("GBP");
    expect(localCurrency(["pt-BR", "pt"], "en")).toBe("BRL");
    expect(localCurrency(["en_NG"], "en")).toBe("NGN");
  });

  it("is the euro in every country that has it", () => {
    for (const tag of ["de-DE", "fr-FR", "el-GR", "hr-HR", "en-IE"]) {
      expect(localCurrency([tag], "en"), tag).toBe("EUR");
    }
    // Not every country in Europe has it.
    expect(localCurrency(["de-CH"], "en")).toBe("CHF");
    expect(localCurrency(["sv-SE"], "en")).toBeNull();
  });

  it("is taken from the first language that names a country, also behind an alphabet", () => {
    expect(localCurrency(["en", "tr-TR", "de-DE"], "en")).toBe("TRY");
    expect(localCurrency(["en-US", "tr-TR"], "tr")).toBeNull();
    expect(localCurrency(["zh-Hant-HK"], "en")).toBe("HKD");
  });

  it("is not shown next to dollars, or when there is no rate for it", () => {
    expect(localCurrency(["en-US"], "en")).toBeNull();
    expect(localCurrency(["is-IS"], "en")).toBeNull();
    expect(localCurrency(["en"], "en")).toBeNull();
    expect(localCurrency([], "en")).toBeNull();
  });

  it("is the lira for somebody who reads the page in Turkish and says nothing else", () => {
    expect(localCurrency(["tr"], "tr")).toBe("TRY");
    expect(localCurrency([], "tr")).toBe("TRY");
  });

  it("is not guessed for somebody who reads Spanish and names no country", () => {
    expect(localCurrency(["es"], "es")).toBeNull();
    expect(localCurrency([], "es")).toBeNull();
    // Latin America as a whole is twenty countries, not one.
    expect(localCurrency(["es-419", "es"], "es")).toBeNull();
    // Whoever chose Spanish by hand on a Turkish phone is still in Türkiye.
    expect(localCurrency(["tr-TR"], "es")).toBe("TRY");
  });

  it("is that of the country a Spanish browser names", () => {
    expect(localCurrency(["es-MX", "es"], "es")).toBe("MXN");
    expect(localCurrency(["es", "es-CO"], "es")).toBe("COP");
    expect(localCurrency(["es-AR"], "es")).toBe("ARS");
    expect(localCurrency(["es-CL"], "es")).toBe("CLP");
    expect(localCurrency(["es-PE"], "es")).toBe("PEN");
    expect(localCurrency(["es-ES"], "es")).toBe("EUR");
    // Dollars need no second line, and a country without a rate shows none.
    expect(localCurrency(["es-US"], "es")).toBeNull();
    expect(localCurrency(["es-EC"], "es")).toBeNull();
    expect(localCurrency(["es-UY"], "es")).toBeNull();
  });
});
