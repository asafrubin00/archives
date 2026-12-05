declare module '*/vendor/foliate/view.js' {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export const makeBook: (file: Blob | File) => Promise<any>;
}
declare module '*/vendor/foliate/epubcfi.js' {
  export const compare: (a: string, b: string) => number;
  export const collapse: (cfi: string, toEnd?: boolean) => string;
  export const parse: (cfi: string) => unknown;
}
declare module '*/vendor/foliate/overlayer.js' {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export const Overlayer: { highlight: any; underline: any; squiggly: any; outline: any };
}
declare module '*/vendor/foliate/footnotes.js' {
  export function isFootnoteReference(a: Element): { yes: boolean; maybe(): boolean };
  export function extractFootnote(doc: Document, anchor: (doc: Document) => Element): Element;
}
