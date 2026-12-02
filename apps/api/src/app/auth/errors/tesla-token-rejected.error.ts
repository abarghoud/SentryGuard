export class TeslaTokenRejectedError extends Error {
  public constructor() {
    super('Tesla rejected the refresh token');
    this.name = 'TeslaTokenRejectedError';
  }
}
