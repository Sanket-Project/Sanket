import type { IndustryCode } from "@/types/api";

/** The product SANKET parks imported SKUs under until they are put in a style. */
export const CATCH_ALL_EXTERNAL_ID = "__imported__";

export const isCatchAll = (product: { external_id: string | null }) =>
  product.external_id === CATCH_ALL_EXTERNAL_ID;

/** What a product family is called: a "style" in fashion, a "product group" elsewhere. */
export const styleNoun = (industry: IndustryCode, plural = false) =>
  industry === "fashion" ? (plural ? "styles" : "style") : plural ? "product groups" : "product group";
