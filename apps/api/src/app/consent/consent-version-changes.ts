import i18n from '../../i18n';
import { ConsentChange, ConsentChangesDescriber, ConsentVersion } from './consent-version.types';

export class ConsentVersionChanges {
  public constructor(
    private readonly history: ConsentVersion[],
    private readonly version: string,
    private readonly locale: string
  ) {}

  public listSince(acceptedVersion: string | undefined): ConsentChange[] {
    const describers = this.findVersionsAfter(acceptedVersion).map((consentVersion) => consentVersion.describeChanges);
    const knownDescribers = describers.filter((describeChanges): describeChanges is ConsentChangesDescriber => describeChanges !== null);
    const hasUndescribedVersion = knownDescribers.length !== describers.length;

    if (hasUndescribedVersion) {
      return [];
    }

    return knownDescribers.flatMap((describeChanges) => describeChanges((key) => this.translate(key)));
  }

  private findVersionsAfter(acceptedVersion: string | undefined): ConsentVersion[] {
    const acceptedIndex = this.findIndex(acceptedVersion);
    const targetIndex = this.findIndex(this.version);
    const isKnownUpgrade = acceptedIndex !== -1 && targetIndex > acceptedIndex;

    return isKnownUpgrade ? this.history.slice(acceptedIndex + 1, targetIndex + 1) : [];
  }

  private findIndex(version: string | undefined): number {
    return this.history.findIndex((consentVersion) => consentVersion.version === version);
  }

  private translate(key: string): string {
    return i18n.t(key, { lng: this.locale, ns: 'common' });
  }
}
