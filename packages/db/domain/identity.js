export const validName = (name) => /^[a-z][a-z0-9-]{2,39}$/.test(name);
export const validPassword = (value) => value.length >= 12 && value.length <= 128;
