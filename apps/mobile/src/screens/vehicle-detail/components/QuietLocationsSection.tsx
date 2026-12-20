import type { JSX } from 'react';

import { AppSwitch, ListRow, ListSection } from '../../../core/ui';
import { QuietLocations } from '../../../features/vehicles/domain/entities';
import { TranslationFunction } from '../vehicle-detail.types';

interface QuietLocationsSectionProps {
  isBreakInExtensionLocked: boolean;
  isDisabled: boolean;
  onToggle(key: keyof QuietLocations): void;
  quietLocations: QuietLocations;
  t: TranslationFunction;
}

export function QuietLocationsSection({
  isBreakInExtensionLocked,
  isDisabled,
  onToggle,
  quietLocations,
  t,
}: QuietLocationsSectionProps): JSX.Element {
  const isBreakInSwitchDisabled = isDisabled || isBreakInExtensionLocked;

  return (
    <ListSection header={t('vehicle.quietLocationsSection')} footer={t('vehicle.quietLocationsFooter')}>
      <ListRow
        title={t('vehicle.quietAtHome')}
        accessory={
          <AppSwitch
            accessibilityLabel={t('vehicle.quietAtHome')}
            disabled={isDisabled}
            value={quietLocations.home}
            onValueChange={() => onToggle('home')}
          />
        }
      />
      <ListRow
        title={t('vehicle.quietAtWork')}
        accessory={
          <AppSwitch
            accessibilityLabel={t('vehicle.quietAtWork')}
            disabled={isDisabled}
            value={quietLocations.work}
            onValueChange={() => onToggle('work')}
          />
        }
      />
      <ListRow
        title={t('vehicle.quietAtFavorites')}
        accessory={
          <AppSwitch
            accessibilityLabel={t('vehicle.quietAtFavorites')}
            disabled={isDisabled}
            value={quietLocations.favorites}
            onValueChange={() => onToggle('favorites')}
          />
        }
      />
      <ListRow
        title={t('vehicle.quietIncludesBreakIn')}
        subtitle={t('vehicle.quietIncludesBreakInWarning')}
        accessory={
          <AppSwitch
            accessibilityLabel={t('vehicle.quietIncludesBreakIn')}
            disabled={isBreakInSwitchDisabled}
            value={quietLocations.includeBreakIn}
            onValueChange={() => onToggle('includeBreakIn')}
          />
        }
      />
    </ListSection>
  );
}
