export type Principal = { id: string; cooperativeId: string; roles: readonly string[] };
export function hasGrant(actor: Principal, scope: string, role: string) {
  return actor.cooperativeId === scope && actor.roles.includes(role);
}
export function permits(
  actor: Principal,
  scope: string,
  action:
    | "supply.read"
    | "password.change"
    | "stock.count"
    | "loss.approve"
    | "stock.receive"
    | "supplier.refund"
    | "price.set"
    | "product.edit",
  ownerId?: string,
) {
  if (!actor.id || !scope || actor.cooperativeId !== scope) return false;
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
