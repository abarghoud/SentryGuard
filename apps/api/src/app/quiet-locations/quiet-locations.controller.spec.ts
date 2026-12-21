import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Test, TestingModule } from '@nestjs/testing';
import { mock, MockProxy } from 'jest-mock-extended';

import { ConsentGuard } from '../../common/guards/consent.guard';
import { User } from '../../entities/user.entity';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { QuietLocationsController } from './quiet-locations.controller';
import { UpdateQuietLocationsDto } from './update-quiet-locations.dto';
import { UpdateQuietLocationsResult } from './quiet-locations.types';
import { VehicleQuietLocationsConfigService } from './vehicle-quiet-locations-config.service';

describe('The QuietLocationsController class', () => {
  const fakeUser = { userId: 'test-user-id' } as User;
  const fakeVin = 'VIN123';
  const fakeBody: UpdateQuietLocationsDto = {
    favorites: false,
    home: true,
    includeBreakIn: false,
    work: true,
  };
  const fakeResult: UpdateQuietLocationsResult = {
    quiet_at_favorites: false,
    quiet_at_home: true,
    quiet_at_work: true,
    quiet_includes_break_in: false,
    success: true,
  };

  let controller: QuietLocationsController;
  let mockService: MockProxy<VehicleQuietLocationsConfigService>;

  beforeEach(async () => {
    mockService = mock<VehicleQuietLocationsConfigService>();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [QuietLocationsController],
      providers: [
        { provide: VehicleQuietLocationsConfigService, useValue: mockService },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: jest.fn(() => true) })
      .overrideGuard(ConsentGuard)
      .useValue({ canActivate: jest.fn(() => true) })
      .compile();

    controller = module.get<QuietLocationsController>(QuietLocationsController);
  });

  describe('The controller', () => {
    it('should require an authenticated user who gave consent', () => {
      expect(Reflect.getMetadata(GUARDS_METADATA, QuietLocationsController)).toStrictEqual([JwtAuthGuard, ConsentGuard]);
    });
  });

  describe('The updateQuietLocations() method', () => {
    describe('When the body is valid', () => {
      let result: UpdateQuietLocationsResult;

      beforeEach(async () => {
        mockService.updateQuietLocations.mockResolvedValue(fakeResult);

        result = await controller.updateQuietLocations(
          fakeVin,
          fakeUser,
          fakeBody
        );
      });

      it('should update the quiet locations of the current user vehicle', () => {
        expect(mockService.updateQuietLocations).toHaveBeenCalledWith(
          'test-user-id',
          fakeVin,
          fakeBody
        );
      });

      it('should return the updated quiet locations', () => {
        expect(result).toStrictEqual(fakeResult);
      });
    });
  });
});
