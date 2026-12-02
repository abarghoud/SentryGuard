export const teslaTokenEndpointRequirementsSymbol = Symbol('TeslaTokenEndpointRequirements');

export interface TeslaTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token: string;
}

export interface TeslaTokenEndpointRequirements {
  requestTokenRefresh(refreshToken: string): Promise<TeslaTokenResponse>;
}
