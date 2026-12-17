import { permits, hasGrant, matches } from "@soko/db";
test("permissions remain independent and explicitly scoped", () => {
    const staff = { id: "one", cooperativeId: "campus", roles: ["STAFF"] };
    const treasurer = { ...staff, roles: ["TREASURER"] };
    expect(hasGrant(staff, "elsewhere", "STAFF")).toBe(false);
    expect(permits(staff, "campus", "stock.receive")).toBe(true);
    expect(permits(staff, "campus", "price.set")).toBe(false);
    expect(permits(treasurer, "campus", "stock.receive")).toBe(false);
    expect(permits(treasurer, "campus", "price.set")).toBe(true);
    expect(permits(staff, "other", "supply.read")).toBe(false);
    expect(permits(staff, "campus", "password.change", "two")).toBe(false);
    expect(permits(staff, "campus", "password.change", "one")).toBe(true);
    expect(permits(staff, "campus", "unknown")).toBe(false);
});
test("invalid stored credentials fail closed", async () => {
    expect(await matches("invalid password", "broken:00")).toBe(false);
});
