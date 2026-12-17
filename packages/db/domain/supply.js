export function outstanding(line) {
    const { ordered, received, refunded } = line;
    if (![ordered, received, refunded].every((n) => Number.isSafeInteger(n) && n >= 0) ||
        ordered === 0 ||
        received + refunded > ordered)
        throw Error("INVALID_SUPPLY_QUANTITY");
    return ordered - received - refunded;
}
