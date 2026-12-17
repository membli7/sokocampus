import { validateCatalogue, catalogueDecision } from "@soko/db";
const base = { key: "k", productId: "p", version: 3 };
const item = {
    id: "p",
    version: 3,
    grade: "A",
    name: "Tomatoes",
    unit: "box",
    farm: "Farm",
    photo: "",
    price: "350.00",
    published: true,
    onHand: 40,
    reserved: 0,
    available: 40,
};
const price = { ...base, action: "price", price: "350.00", published: true };
const details = {
    ...base,
    action: "details",
    name: "Tomatoes",
    grade: "A",
    unit: "box",
    farm: "Farm",
    photo: "/produce/tomatoes.jpg",
};
test("market pricing accepts only positive fixed decimal strings", () => {
    for (const amount of ["", "0.00", "-1.00", "2.555", "1e4", "10000000000000000.00", " 10.00"])
        expect(validateCatalogue({ ...price, price: amount })).toBe("INVALID_PRICE");
    expect(validateCatalogue(price)).toBeNull();
    expect(catalogueDecision({ ...item, available: 0 }, price)).toBe("NO_AVAILABLE_STOCK");
    expect(catalogueDecision(item, { ...price, version: 1 })).toBe("PRODUCT_CHANGED");
});
test("public labels cannot overwrite the price or publish a different unit", () => {
    expect(validateCatalogue(details)).toBeNull();
    expect(validateCatalogue({ ...details, photo: "https://example.org/image.jpg" })).toBe("INVALID_PHOTO");
    expect(validateCatalogue({ ...details, farm: " " })).toBe("INVALID_DETAILS");
    expect(catalogueDecision(item, { ...details, unit: "crate" })).toEqual({
        price: "350.00",
        published: false,
    });
    expect(catalogueDecision(item, details)).toEqual({ price: "350.00", published: true });
});
