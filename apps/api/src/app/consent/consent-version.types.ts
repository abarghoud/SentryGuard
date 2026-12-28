export type ConsentTextTranslator = (key: string) => string;

export interface ConsentChange {
  description: string;
  title: string;
}

export type ConsentChangesDescriber = (t: ConsentTextTranslator) => ConsentChange[];

export interface ConsentVersion {
  describeChanges: ConsentChangesDescriber | null;
  version: string;
}
