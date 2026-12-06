import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Or, Repository } from 'typeorm';

import { AlertEvent, AlertEventNotificationStatus, AlertEventSeverity, AlertEventType } from '../../entities/alert-event.entity';

const maxAlertEventsPerUser = 50;

export interface AlertEventDto {
  created_at: Date;
  id: string;
  muted: boolean;
  severity: AlertEventSeverity;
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
    const events = await this.alertEventRepository.find({
      order: { created_at: 'DESC' },
      take: maxAlertEventsPerUser,
      where: { userId },
    });
    return events.map((event) => this.toDto(event));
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
    vehicleDisplayName?: string,
    muted = false
  ): Promise<string> {
    return await this.save({ muted, notification_status: AlertEventNotificationStatus.Pending, severity, type, userId, vehicle_display_name: vehicleDisplayName, vin });
  }

  public async recordAlreadyNotified(
    userId: string,
    vin: string,
    type: AlertEventType,
    severity: AlertEventSeverity,
    vehicleDisplayName?: string,
    muted = false
  ): Promise<string> {
    return await this.save({ muted, notification_status: AlertEventNotificationStatus.Sent, severity, type, userId, vehicle_display_name: vehicleDisplayName, vin });
  }

  private async save(fields: Pick<AlertEvent, 'muted' | 'severity' | 'type' | 'userId' | 'vin'> & Partial<AlertEvent>): Promise<string> {
    const savedEvent = await this.alertEventRepository.save(this.alertEventRepository.create(fields));
    await this.deleteOldAlertEvents(fields.userId);
    return savedEvent.id;
  }

  private async deleteOldAlertEvents(userId: string): Promise<void> {
    const oldAlertIds = await this.findOldAlertEventIds(userId);
    if (oldAlertIds.length === 0) {
      return;
    }

    await this.alertEventRepository.delete(oldAlertIds);
  }

  private async findOldAlertEventIds(userId: string): Promise<string[]> {
    const alerts = await this.alertEventRepository.find({
      order: { created_at: 'DESC' },
      select: { id: true },
      skip: maxAlertEventsPerUser,
      where: {
        notification_status: Or(IsNull(), Not(AlertEventNotificationStatus.Pending)),
        userId,
      },
    });
    return alerts.map((alert) => alert.id);
  }

  private toDto(event: AlertEvent): AlertEventDto {
    return {
      created_at: event.created_at,
      id: event.id,
      muted: event.muted ?? false,
      severity: event.severity,
      type: event.type,
      vehicle_display_name: event.vehicle_display_name,
      vin: event.vin,
    };
  }
}
