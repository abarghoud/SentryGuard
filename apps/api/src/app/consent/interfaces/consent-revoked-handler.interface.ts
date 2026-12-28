export const ConsentRevokedHandlerSymbol = Symbol('ConsentRevokedHandler');

export interface ConsentRevokedEvent {
  userId: string;
  vehicleVins: string[];
}

export interface ConsentRevokedHandler {
  handleAccountDeleted(event: ConsentRevokedEvent): Promise<void>;
  handleConsentRevoked(event: ConsentRevokedEvent): Promise<void>;
}
