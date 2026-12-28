export interface ConsentStatus {
  acceptedVersion?: string;
  hasConsent: boolean;
  isRevoked?: boolean;
}

export interface ConsentChange {
  description: string;
  title: string;
}

export interface ConsentTextResponse {
  appTitle: string;
  changes?: ConsentChange[];
  locale: string;
  partnerName: string;
  text: string;
  version: string;
}

export interface ConsentAcceptRequest {
  appTitle: string;
  locale: string;
  partnerName: string;
  text: string;
  version: string;
}
