import { permits, type Principal } from "../domain/access";
type Credential = { id: string; passwordHash: string };
type Ports = {
  find: (username: string) => Promise<Credential | null>;
  session: (raw: string) => Promise<Principal | null>;
  byId: (id: string) => Promise<Credential | null>;
  verify: (input: string, hash?: string) => Promise<boolean>;
  hash: (input: string) => Promise<string>;
  issue: (account: Credential, raw: string) => Promise<string | null>;
  replace: (id: string, raw: string, hash: string) => Promise<boolean>;
};
export function credentials(store: Ports) {
  return {
    async login(username: string, password: string, raw: string) {
      const account = await store.find(username);
      const local = account && !account.passwordHash.startsWith("google:");
      const valid = await store.verify(password, local ? account.passwordHash : undefined);
      return local && valid ? store.issue(account, raw) : null;
    },
    async change(id: string, raw: string, password: string, next: string) {
      const actor = await store.session(raw);
      if (!actor || !permits(actor, actor.cooperativeId, "password.change", id)) return "SIGN_IN";
      const account = await store.byId(id);
      if (
        !account ||
        account.passwordHash.startsWith("google:") ||
        !(await store.verify(password, account.passwordHash))
      )
        return "CURRENT_PASSWORD";
      if (password === next) return "NEW_PASSWORD";
      return (await store.replace(id, raw, await store.hash(next))) ? "OK" : "SIGN_IN";
    },
  };
}
