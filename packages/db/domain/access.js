export function hasGrant(actor, scope, role) {
    return actor.cooperativeId === scope && actor.roles.includes(role);
}
export function permits(actor, scope, action, ownerId) {
    if (!actor.id || !scope || actor.cooperativeId !== scope)
        return false;
    switch (action) {
        case "supply.read":
            return hasGrant(actor, scope, "STAFF") || hasGrant(actor, scope, "TREASURER");
        case "product.edit":
        case "stock.count":
        case "stock.receive":
            return hasGrant(actor, scope, "STAFF");
        case "supplier.refund":
        case "loss.approve":
        case "price.set":
            return hasGrant(actor, scope, "TREASURER");
        case "password.change":
            return actor.id === ownerId;
        default:
            return false;
    }
}
