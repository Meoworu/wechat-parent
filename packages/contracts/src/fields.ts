import { minLength, pipe, string, trim } from 'valibot'
export { parse, safeParse, strictObject } from 'valibot'
export const nonBlank = pipe(string(), trim(), minLength(1))
