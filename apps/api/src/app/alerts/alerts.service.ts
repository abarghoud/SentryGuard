import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOperator, IsNull, Not, Or, Repository } from 'typeorm';

import { AlertEvent, AlertEventNotificationStatus, AlertEventSeverity, AlertEventType } from '../../entities/alert-event.entity';
import { AlertSuppressionReason } from './enums/alert-suppression-reason.enum';

const maxAlertEventsPerUser = 50;

export interface AlertEventDto {
  created_at: Date;
  id: string;
  muted: boolean;
  severity: AlertEventSeverity;
  suppression_reason: AlertSuppressionReason | null;
  type: AlertEventType;
  vehicle_display_name?: string | null;
  vin: string;
}

@Injectable()
export class AlertsService {
  constructor(
    @InjectRepository(AlertEvent)
    private readonly alertEventRepository: Repository<AlertEvent>
  ) {}

  public async listForUser(userId: string): Promise<AlertEventDto[]> {
    const [deliveredEvents, suppressedEvents] = await Promise.all([
      this.findLatest(userId, IsNull()),
      this.findLatest(userId, Not(IsNull())),
    ]);

    const events = [...deliveredEvents, ...suppressedEvents];
    const newestFirst = events.sort((first, second) => second.created_at.getTime() - first.created_at.getTime());

    return newestFirst.map((event) => this.toDto(event));
  }

  public async clearForUser(userId: string): Promise<void> {
    await this.alertEventRepository.delete({ userId });
  }

  public async deleteForUser(userId: string, alertId: string): Promise<void> {
    await this.alertEventRepository.delete({ id: alertId, userId });
  }

  public async record(
    userId: string,
    vin: string,
    type: AlertEventType,
    severity: AlertEventSeverity,
    vehicleDisplayName?: string
  ): Promise<string> {
    return await this.save({ notification_status: AlertEventNotificationStatus.Pending, severity, type, userId, vehicle_display_name: vehicleDisplayName, vin });
  }

  public async recordAlreadyNotified(
    userId: string,
    vin: string,
    type: AlertEventType,
    severity: AlertEventSeverity,
    vehicleDisplayName?: string
  ): Promise<string> {
    return await this.save({ notification_status: AlertEventNotificationStatus.Sent, severity, type, userId, vehicle_display_name: vehicleDisplayName, vin });
  }

  public async recordSuppressed(
    userId: string,
    vin: string,
    type: AlertEventType,
    severity: AlertEventSeverity,
    suppressionReason: AlertSuppressionReason,
    vehicleDisplayName?: string
  ): Promise<string> {
    return await this.save({ notification_status: AlertEventNotificationStatus.Sent, severity, suppression_reason: suppressionReason, type, userId, vehicle_display_name: vehicleDisplayName, vin });
  }

  private async findLatest(userId: string, suppression: FindOperator<AlertSuppressionReason>): Promise<AlertEvent[]> {
    return await this.alertEventRepository.find({
      order: { created_at: 'DESC' },
      take: maxAlertEventsPerUser,
      where: { suppression_reason: suppression, userId },
    });
  }

  private async save(fields: Pick<AlertEvent, 'severity' | 'type' | 'userId' | 'vin'> & Partial<AlertEvent>): Promise<string> {
    const suppressionReason = fields.suppression_reason ?? null;
    const isMuted = suppressionReason === AlertSuppressionReason.Muted;
    const event = this.alertEventRepository.create({ ...fields, muted: isMuted });
    const savedEvent = await this.alertEventRepository.save(event);
    const sameKindOfAlerts = suppressionReason === null ? IsNull() : Not(IsNull());

    await this.deleteOldAlertEvents(fields.userId, sameKindOfAlerts);
    return savedEvent.id;
  }

  private async deleteOldAlertEvents(userId: string, suppression: FindOperator<AlertSuppressionReason>): Promise<void> {
    const oldAlertIds = await this.findOldAlertEventIds(userId, suppression);
    if (oldAlertIds.length === 0) {
      return;
    }

    await this.alertEventRepository.delete(oldAlertIds);
  }

  private async findOldAlertEventIds(userId: string, suppression: FindOperator<AlertSuppressionReason>): Promise<string[]> {
    const noLongerPending = Or(IsNull(), Not(AlertEventNotificationStatus.Pending));
    const alerts = await this.alertEventRepository.find({
      order: { created_at: 'DESC' },
      select: { id: true },
      skip: maxAlertEventsPerUser,
      where: { notification_status: noLongerPending, suppression_reason: suppression, userId },
    });
    return alerts.map((alert) => alert.id);
  }

  private toDto(event: AlertEvent): AlertEventDto {
    const suppressionReason = event.suppression_reason ?? null;

    return {
      created_at: event.created_at,
      id: event.id,
      muted: suppressionReason === AlertSuppressionReason.Muted,
      severity: event.severity,
      suppression_reason: suppressionReason,
      type: event.type,
      vehicle_display_name: event.vehicle_display_name,
      vin: event.vin,
    };
  }
}
