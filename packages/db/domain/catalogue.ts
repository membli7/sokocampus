import { cents } from "./posting";

export const producePhotos = ["/produce/tomatoes.jpg", "/produce/carrots.jpg"] as const;
export type ProductCard = {
  id: string;
  name: string;
  grade: string;
  unit: string;
  farm: string;
  photo: string;
  version: number;
  available: number;
  onHand: number;
  reserved: number;
  price: string | null;
  published: boolean;
};
type Base = { productId: string; version: number; key: string };
export type CatalogueChange = Base &
  (
    | { action: "details"; name: string; grade: string; unit: string; farm: string; photo: string }
    | { action: "price"; price: string; published: boolean }
  );

export function validateCatalogue(change: CatalogueChange) {
  if (change.action === "price") {
    if (typeof change.published !== "boolean") return "INVALID_INPUT";
    if (
      typeof change.price !== "string" ||
      !/^(0|[1-9]\d{0,15})\.\d{2}$/.test(change.price) ||
      cents(change.price) <= 0n
    )
      return "INVALID_PRICE";
  } else {
    if (
      ![change.name, change.grade, change.unit, change.farm].every(
        (value) => typeof value === "string" && value.trim().length > 0 && value.length <= 120,
      )
    )
      return "INVALID_DETAILS";
    if (change.photo !== "" && !producePhotos.some((photo) => photo === change.photo))
      return "INVALID_PHOTO";
  }
  return null;
}

export function catalogueDecision(item: ProductCard, change: CatalogueChange) {
  if (item.version !== change.version) return "PRODUCT_CHANGED";
  if (change.action === "price") {
    if (change.published && item.available <= 0) return "NO_AVAILABLE_STOCK";
    return { price: change.price, published: change.published };
  }
  // One listing unit always represents one purchased unit. Recheck pricing after relabelling.
  const changed =
    item.name !== change.name || item.grade !== change.grade || item.unit !== change.unit;
  return { published: item.published && !changed, price: item.price };
}
