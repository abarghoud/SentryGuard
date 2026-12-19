import * as WebBrowser from 'expo-web-browser';
import type { JSX } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { BreakInSensitivity } from '@sentryguard/vehicles-domain';

WebBrowser.maybeCompleteAuthSession();

import { readableContent, screenPadding, spacing } from '../core/design/metrics';
import { TextVariant } from '../core/design/typography';
import { useTabPaneInsets } from '../core/design/use-screen-inset';
import { useThemeColors } from '../core/theme';
import { AppSwitch, AppText, GlassButton, GlassButtonVariant, Icon, ListRow, ListSection, SegmentedControl, Surface, VinMask } from '../core/ui';
import {
  confirmTelemetryDeletion,
  openVirtualKey,
  resolveVehicleAlertSoundId,
  resolveVehicleName,
} from './vehicle-detail/vehicle-detail.helpers';
import { OffensiveResponse } from '../features/vehicles/domain/entities';
import { resolveAlertSound } from '../features/notifications/domain/alert-sounds';
import { SoundSelectorModal } from './settings/SoundSelectorModal';
import { QuietLocationsSection } from './vehicle-detail/components/QuietLocationsSection';
import { AlertSoundTarget, VehicleAction } from './vehicle-detail/vehicle-detail.types';
import { useVehicleDetail } from './vehicle-detail/use-vehicle-detail';
import type { VehicleDetailScreenProps } from '../core/navigation';

const contentBottomPadding = spacing.xxl * 2;

interface VehicleDetailViewProps {
  vehicleId: string;
}

export function VehicleDetailScreen({ route }: VehicleDetailScreenProps): JSX.Element {
  return <VehicleDetailView vehicleId={route.params.vehicleId} />;
}

export function VehicleDetailView({ vehicleId }: VehicleDetailViewProps): JSX.Element {
  const colors = useThemeColors();
  const paneInsets = useTabPaneInsets();
  const {
    actionMutation,
    alertSoundMutation,
    breakInDetection,
    breakInReactionDelayOptions,
    breakInSensitivityOptions,
    feedback,
    isActionRunning,
    isBreakInDetectionVisible,
    isCounterMeasureConfigurable,
    isQuietBreakInExtensionLocked,
    onBreakInReactionDelayChange,
    onBreakInSensitivityChange,
    onToggleQuietLocation,
    openSoundSelector,
    quietLocations,
    scopeMutation,
    setFeedback,
    setOpenSoundSelector,
    t,
    vehicle,
    vehicleCommandsAuthorized,
  } = useVehicleDetail(vehicleId);

  if (!vehicle) {
    return (
      <View style={[styles.loading, { backgroundColor: colors.systemGroupedBackground }]}>
        <AppText variant={TextVariant.Subhead} color={colors.secondaryLabel}>
          {t('common.loading')}
        </AppText>
      </View>
    );
  }

  const isProtected = vehicle.sentry_mode_monitoring_enabled || vehicle.break_in_monitoring_enabled;
  const statusSurface = isProtected ? colors.successFill : colors.fill;
  const statusGlyph = isProtected ? colors.onSuccess : colors.secondaryLabel;

  return (
    <ScrollView
      style={{ backgroundColor: colors.systemGroupedBackground }}
      contentContainerStyle={[
        styles.content,
        {
          paddingBottom: contentBottomPadding + paneInsets.paddingBottom,
          paddingTop: spacing.md + paneInsets.paddingTop,
        },
      ]}
      contentInsetAdjustmentBehavior={paneInsets.contentInsetAdjustmentBehavior}
    >
      {paneInsets.isInsideTabs ? (
        <AppText variant={TextVariant.LargeTitle} style={styles.title}>
          {resolveVehicleName(vehicle, t)}
        </AppText>
      ) : null}
      <Surface style={styles.statusCard}>
        <View style={[styles.statusIcon, { backgroundColor: statusSurface }]}>
          <Icon name={isProtected ? 'checkmark.shield.fill' : 'exclamationmark.shield.fill'} size={22} color={statusGlyph} />
        </View>
        <View style={styles.statusText}>
          <AppText variant={TextVariant.Headline}>{isProtected ? t('common.protected') : t('common.toConfigure')}</AppText>
          <VinMask vin={vehicle.vin} />
        </View>
      </Surface>

      {!vehicle.key_paired ? (
        <Surface style={styles.lockedCard}>
          <AppText variant={TextVariant.Headline}>{t('onboarding.virtualKeyTitle')}</AppText>
          <AppText variant={TextVariant.Subhead} color={colors.secondaryLabel}>
            {t('vehicle.lockedKeyDescription')}
          </AppText>
          <GlassButton label={t('vehicle.openTesla')} icon="arrow.up.right.square" variant={GlassButtonVariant.Secondary} onPress={() => void openVirtualKey(setFeedback, t)} />
        </Surface>
      ) : null}

      <ListSection header={t('vehicle.sentrySection')}>
        <ListRow
          title={t('vehicle.monitoring')}
          subtitle={vehicle.sentry_mode_monitoring_enabled ? t('vehicle.sentryEnabledDescription') : t('vehicle.sentryDisabledDescription')}
          accessory={
            <AppSwitch
              accessibilityLabel={t('vehicle.alertSentry')}
              disabled={isActionRunning}
              value={vehicle.sentry_mode_monitoring_enabled}
              onValueChange={() => {
                if (vehicle.sentry_mode_monitoring_enabled) {
                  confirmTelemetryDeletion(() => actionMutation.mutate(VehicleAction.DeleteTelemetry), t);
                  return;
                }

                actionMutation.mutate(VehicleAction.ConfigureTelemetry);
              }}
            />
          }
        />
        {vehicle.sentry_mode_monitoring_enabled ? (
          <ListRow
            title={t('vehicle.sentryAlertSound')}
            value={t(resolveAlertSound(resolveVehicleAlertSoundId(vehicle, AlertSoundTarget.Sentry)).labelKey)}
            showChevron
            onPress={() => setOpenSoundSelector(AlertSoundTarget.Sentry)}
          />
        ) : null}
      </ListSection>

      <ListSection header={t('vehicle.intrusionSection')}>
        <ListRow
          title={t('vehicle.monitoring')}
          subtitle={vehicle.break_in_monitoring_enabled ? t('vehicle.intrusionEnabledDescription') : t('vehicle.intrusionDisabledDescription')}
          accessory={
            <AppSwitch
              accessibilityLabel={t('vehicle.alertIntrusion')}
              disabled={isActionRunning}
              value={vehicle.break_in_monitoring_enabled === true}
              onValueChange={() => actionMutation.mutate(VehicleAction.ToggleBreakIn)}
            />
          }
        />
        {isCounterMeasureConfigurable ? (
          <>
            <View style={styles.offensiveRow}>
              <AppText variant={TextVariant.Body}>{t('vehicle.offensive')}</AppText>
              <SegmentedControl
                value={(vehicle.break_in_offensive_response as OffensiveResponse) ?? OffensiveResponse.Disabled}
                onChange={(value) => actionMutation.mutate(value)}
                options={[
                  { label: t('vehicle.offensiveDisabled'), value: OffensiveResponse.Disabled },
                  { label: t('vehicle.offensiveHonk'), value: OffensiveResponse.Honk },
                  { label: t('vehicle.offensiveFart'), value: OffensiveResponse.Fart },
                ]}
              />
              <AppText variant={TextVariant.Footnote} color={colors.secondaryLabel}>
                {vehicle.break_in_offensive_response === OffensiveResponse.Honk
                  ? t('vehicle.offensiveEnabledDescription')
                  : vehicle.break_in_offensive_response === OffensiveResponse.Fart
                  ? t('vehicle.offensiveFartEnabledDescription')
                  : t('vehicle.offensiveDisabledDescription')}
              </AppText>
            </View>
            <ListRow
              title={t('vehicle.autoSentry')}
              subtitle={t('vehicle.autoSentryDescription')}
              accessory={
                <AppSwitch
                  accessibilityLabel={t('vehicle.autoSentry')}
                  disabled={isActionRunning}
                  value={vehicle.break_in_auto_sentry_mode_enabled === true}
                  onValueChange={() => actionMutation.mutate(VehicleAction.ToggleAutoSentry)}
                />
              }
            />
          </>
        ) : null}
        {vehicle.break_in_monitoring_enabled ? (
          <ListRow
            title={t('vehicle.breakInAlertSound')}
            value={t(resolveAlertSound(resolveVehicleAlertSoundId(vehicle, AlertSoundTarget.BreakIn)).labelKey)}
            showChevron
            onPress={() => setOpenSoundSelector(AlertSoundTarget.BreakIn)}
          />
        ) : null}
      </ListSection>

      {isBreakInDetectionVisible ? (
        <ListSection header={t('vehicle.breakInDetectionSection')} footer={t('vehicle.breakInDetectionFooter')}>
          <View style={styles.detectionRow}>
            <AppText variant={TextVariant.Body}>{t('vehicle.breakInSensitivity')}</AppText>
            <SegmentedControl
              value={breakInDetection.sensitivity}
              onChange={onBreakInSensitivityChange}
              options={breakInSensitivityOptions}
            />
            <AppText variant={TextVariant.Footnote} color={colors.secondaryLabel}>
              {breakInDetection.sensitivity === BreakInSensitivity.RepeatedPulls
                ? t('vehicle.breakInRepeatedPullsDescription')
                : t('vehicle.breakInSinglePullDescription')}
            </AppText>
          </View>
          <View style={styles.detectionRow}>
            <AppText variant={TextVariant.Body}>{t('vehicle.breakInReactionDelay')}</AppText>
            <SegmentedControl
              value={String(breakInDetection.reactionDelaySeconds)}
              onChange={onBreakInReactionDelayChange}
              options={breakInReactionDelayOptions}
            />
            <AppText variant={TextVariant.Footnote} color={colors.secondaryLabel}>
              {t('vehicle.breakInReactionDelayDescription')}
            </AppText>
          </View>
        </ListSection>
      ) : null}

      <QuietLocationsSection
        isBreakInExtensionLocked={isQuietBreakInExtensionLocked}
        isDisabled={isActionRunning}
        onToggle={onToggleQuietLocation}
        quietLocations={quietLocations}
        t={t}
      />

      {vehicle.break_in_monitoring_enabled && !vehicleCommandsAuthorized ? (
        <Surface style={styles.lockedCard}>
          <AppText variant={TextVariant.Headline}>{t('vehicle.offensive')}</AppText>
          <AppText variant={TextVariant.Subhead} color={colors.secondaryLabel}>
            {t('vehicle.scopeDescription')}
          </AppText>
          <GlassButton
            label={scopeMutation.isPending ? t('vehicle.openingTesla') : t('vehicle.authorizeOffensive')}
            disabled={scopeMutation.isPending}
            onPress={() => scopeMutation.mutate()}
          />
        </Surface>
      ) : null}

      {feedback ? (
        <AppText variant={TextVariant.Footnote} color={colors.secondaryLabel} style={styles.feedback}>
          {feedback}
        </AppText>
      ) : null}

      <SoundSelectorModal
        isOpen={openSoundSelector !== null}
        onClose={() => setOpenSoundSelector(null)}
        selectedSoundId={
          openSoundSelector === null ? undefined : resolveVehicleAlertSoundId(vehicle, openSoundSelector)
        }
        titleKey={
          openSoundSelector === AlertSoundTarget.BreakIn ? 'vehicle.breakInAlertSound' : 'vehicle.sentryAlertSound'
        }
        descriptionKey={
          openSoundSelector === AlertSoundTarget.BreakIn
            ? 'vehicle.breakInAlertSoundDescription'
            : 'vehicle.sentryAlertSoundDescription'
        }
        onSelectSound={(soundId) => {
          if (openSoundSelector === null) {
            return;
          }

          alertSoundMutation.mutate({ soundId, target: openSoundSelector });
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    ...readableContent,
    gap: spacing.xl,
    paddingHorizontal: screenPadding,
  },
  detectionRow: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  feedback: {
    paddingHorizontal: spacing.xs,
  },
  loading: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
  lockedCard: {
    gap: spacing.md,
  },
  offensiveRow: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  statusCard: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
  },
  statusIcon: {
    alignItems: 'center',
    borderRadius: 12,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  statusText: {
    flex: 1,
    gap: 2,
  },
  title: {
    paddingTop: spacing.xs,
  },
});
