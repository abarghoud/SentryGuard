import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { isBreakInExtensionLocked, readQuietLocations, toggleQuietLocation, toQuietLocationFields } from '@sentryguard/vehicles-domain';

import { useHaptics } from '../../core/design/use-haptics';
import { updateQuietLocationsUseCase } from '../../features/vehicles/di';
import { QuietLocations, Vehicle, VehicleActionResponse } from '../../features/vehicles/domain/entities';
import { resolveSuccessfulResponse } from './vehicle-detail.helpers';
import { TranslationFunction } from './vehicle-detail.types';

interface QuietLocationsOptions {
  onFeedback(message: string | null): void;
  t: TranslationFunction;
  vehicle: Vehicle | undefined;
}

export function useQuietLocations({ onFeedback, t, vehicle }: QuietLocationsOptions) {
  const queryClient = useQueryClient();
  const haptics = useHaptics();
  const quietLocationsMutation = useMutation<VehicleActionResponse, Error, QuietLocations, { previous?: Vehicle[] }>({
    mutationFn: (quietLocations: QuietLocations) => runQuietLocationsUpdate(vehicle, quietLocations, t),
    onMutate: async (quietLocations) => {
      onFeedback(null);
      await queryClient.cancelQueries({ queryKey: ['vehicles'] });
      const previous = queryClient.getQueryData<Vehicle[]>(['vehicles']);

      if (vehicle) {
        queryClient.setQueryData<Vehicle[]>(['vehicles'], (current) =>
          (current ?? []).map((entry) => (entry.vin === vehicle.vin ? { ...entry, ...toQuietLocationFields(quietLocations) } : entry))
        );
      }

      return { previous };
    },
    onError: (error: Error, _quietLocations, context) => {
      if (context?.previous) {
        queryClient.setQueryData(['vehicles'], context.previous);
      }
      haptics.error();
      onFeedback(error.message);
    },
    onSuccess: () => {
      haptics.success();
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ['vehicles'] });
    },
  });
  const { mutate: updateQuietLocations } = quietLocationsMutation;
  const quietLocations = useMemo(() => readQuietLocations(vehicle ?? {}), [vehicle]);
  const isQuietBreakInExtensionLocked = useMemo(() => isBreakInExtensionLocked(quietLocations), [quietLocations]);
  const onToggleQuietLocation = useCallback(
    (key: keyof QuietLocations) => updateQuietLocations(toggleQuietLocation(quietLocations, key)),
    [quietLocations, updateQuietLocations]
  );

  return {
    isQuietBreakInExtensionLocked,
    isQuietLocationsUpdating: quietLocationsMutation.isPending,
    onToggleQuietLocation,
    quietLocations,
  };
}

async function runQuietLocationsUpdate(
  vehicle: Vehicle | undefined,
  quietLocations: QuietLocations,
  t: TranslationFunction
): Promise<VehicleActionResponse> {
  if (!vehicle) {
    throw new Error(t('vehicle.actionRefused'));
  }

  return resolveSuccessfulResponse(await updateQuietLocationsUseCase.execute(vehicle.vin, quietLocations), t);
}
