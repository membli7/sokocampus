export const validName = (name: string) => /^[a-z][a-z0-9-]{2,39}$/.test(name);
export const validPassword = (value: string) => value.length >= 12 && value.length <= 128;
